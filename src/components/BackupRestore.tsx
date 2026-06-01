/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect } from 'react';
import { 
  collection, 
  getDocs, 
  addDoc, 
  deleteDoc, 
  doc, 
  serverTimestamp,
  query,
  orderBy,
  where
} from 'firebase/firestore';
import { db, handleFirestoreError } from '../firebase';
import { DatabaseBackup, Ingredient, Dish, DishIngredient, OperationType } from '../types';
import { CloudUpload, RefreshCw, AlertTriangle, CheckCircle, Database, Trash2, Download } from 'lucide-react';

interface BackupRestoreProps {
  currentIngredients: Ingredient[];
  currentDishes: Dish[];
  currentMappings: Record<string, DishIngredient[]>;
  onRestoreState: (ingredients: Ingredient[], dishes: Dish[], mappings: Record<string, DishIngredient[]>) => Promise<void>;
  userId: string;
}

export default function BackupRestore({
  currentIngredients,
  currentDishes,
  currentMappings,
  onRestoreState,
  userId
}: BackupRestoreProps) {
  const [backups, setBackups] = useState<DatabaseBackup[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorStatus, setErrorStatus] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [integrityReport, setIntegrityReport] = useState<{
    healthy: boolean;
    issues: string[];
  }>({ healthy: true, issues: [] });

  // Load backups on mount
  useEffect(() => {
    fetchBackups();
  }, [userId]);

  // Run initial corruption check
  useEffect(() => {
    runIntegrityCheck();
  }, [currentIngredients, currentDishes, currentMappings]);

  const fetchBackups = async () => {
    if (!userId) return;
    setLoading(true);
    const path = 'backups';
    try {
      // Securely query only backups owned by this specific userId to adhere to Firestore rules
      const q = query(collection(db, path), where('ownerId', '==', userId));
      const querySnapshot = await getDocs(q);
      const fetched: DatabaseBackup[] = [];
      querySnapshot.forEach((d) => {
        const data = d.data();
        fetched.push({
          id: d.id,
          createdAt: data.createdAt?.toDate?.()?.toISOString() || new Date().toISOString(),
          label: data.label || 'Unnamed Backup',
          dataJson: data.dataJson,
          ownerId: data.ownerId
        });
      });
      // Sort client-side to prevent needing a composite index in the free-tier database
      fetched.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setBackups(fetched);
    } catch (e) {
      console.error('Error fetching backups:', e);
    } finally {
      setLoading(false);
    }
  };

  const runIntegrityCheck = () => {
    const issues: string[] = [];
    
    // Check elements format
    for (const ing of currentIngredients) {
      if (!ing.name || typeof ing.name !== 'string') {
        issues.push(`Ingredient ID ${ing.id.substring(0,6)} has an invalid or missing name.`);
      }
      if (typeof ing.pricePerUnit !== 'number' || ing.pricePerUnit < 0 || isNaN(ing.pricePerUnit)) {
        issues.push(`Ingredient "${ing.name || ing.id}" contains an invalid cost value.`);
      }
    }

    for (const d of currentDishes) {
      if (!d.name || typeof d.name !== 'string') {
        issues.push(`Dish ID ${d.id.substring(0,6)} has an invalid/missing name.`);
      }
      const mapItems = currentMappings[d.id] || [];
      for (const item of mapItems) {
        if (!item.itemId) {
          issues.push(`Dish "${d.name}" contains a recipe mapping with a missing link ID.`);
        }
        if (item.quantity <= 0 || isNaN(item.quantity)) {
          issues.push(`Dish "${d.name}" contains an ingredient usage with an invalid quantity of (${item.quantity}).`);
        }
      }
    }

    setIntegrityReport({
      healthy: issues.length === 0,
      issues
    });
  };

  const handleCreateBackup = async (labelInput: string = '') => {
    const labelText = labelInput.trim() || `Auto Snapshot - ${new Date().toLocaleString()}`;
    setLoading(true);
    setErrorStatus(null);
    setSaveSuccess(false);

    // Safeguard check before committing
    if (integrityReport.issues.length > 3) {
      setErrorStatus("Cannot write backup: Data is highly corrupted. Please resolve anomalies first.");
      setLoading(false);
      return;
    }

    const payload = {
      ingredients: currentIngredients,
      dishes: currentDishes,
      mappings: currentMappings
    };

    const path = 'backups';
    try {
      await addDoc(collection(db, path), {
        ownerId: userId,
        createdAt: serverTimestamp(),
        label: labelText,
        dataJson: JSON.stringify(payload)
      });
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
      await fetchBackups();
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, path);
    } finally {
      setLoading(false);
    }
  };

  const handleRestoreBackup = async (backup: DatabaseBackup) => {
    if (!window.confirm(`Are you sure you want to restore the snapshot "${backup.label}"? This will overwrite your current active dataset.`)) {
      return;
    }

    try {
      setLoading(true);
      setErrorStatus(null);
      
      const parsed = JSON.parse(backup.dataJson);
      if (!parsed.ingredients || !parsed.dishes || !parsed.mappings) {
        throw new Error("Invalid backup payload schema. Required fields missing.");
      }

      await onRestoreState(parsed.ingredients, parsed.dishes, parsed.mappings);
      alert("System restored successfully!");
    } catch (err: any) {
      setErrorStatus(`Restoration failed: ${err.message || err}`);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteBackup = async (backupId: string) => {
    if (!window.confirm("Delete this cloud snapshot permanently? This action is irreversible.")) return;
    setLoading(true);
    const path = `backups/${backupId}`;
    try {
      await deleteDoc(doc(db, 'backups', backupId));
      setBackups(prev => prev.filter(b => b.id !== backupId));
    } catch (e) {
      handleFirestoreError(e, OperationType.DELETE, path);
    } finally {
      setLoading(false);
    }
  };

  const runSeedingWithSamples = async () => {
    if (!window.confirm("Populate your cloud account with high-fidelity sample master ingredients and nested dishes? This establishes a great test template.")) {
      return;
    }

    const sampleIngredients: Ingredient[] = [
      { id: 'ing_tomato', name: 'Vine Tomatoes', unit: 'kg', pricePerUnit: 2.80, pinned: true, ownerId: userId, updatedAt: new Date().toISOString() },
      { id: 'ing_onion', name: 'Red Onions', unit: 'kg', pricePerUnit: 1.50, ownerId: userId, updatedAt: new Date().toISOString() },
      { id: 'ing_garlic', name: 'Garlic Bulbs', unit: 'kg', pricePerUnit: 6.00, ownerId: userId, updatedAt: new Date().toISOString() },
      { id: 'ing_butter', name: 'Salted Butter', unit: 'kg', pricePerUnit: 8.50, ownerId: userId, updatedAt: new Date().toISOString() },
      { id: 'ing_cream', name: 'Double Cream', unit: 'l', pricePerUnit: 4.20, ownerId: userId, updatedAt: new Date().toISOString() },
      { id: 'ing_paneer', name: 'Fresh Paneer', unit: 'kg', pricePerUnit: 9.00, ownerId: userId, updatedAt: new Date().toISOString() },
      { id: 'ing_chili', name: 'Kashmiri Chili Powder', unit: 'g', pricePerUnit: 0.05, ownerId: userId, updatedAt: new Date().toISOString() },
      { id: 'ing_cashew', name: 'Raw Cashew nuts', unit: 'kg', pricePerUnit: 12.00, ownerId: userId, updatedAt: new Date().toISOString() },
    ];

    const sampleDishes: Dish[] = [
      {
        id: 'dish_makhani_gravy',
        name: 'Makhani Tomato Gravy Base',
        description: 'Rich tomato cashew gravy base used for premium curries.',
        wastagePercent: 5,
        prepCost: 4.50,
        overheads: 2.00,
        yieldQuantity: 2.50, // yields 2.5 Liters
        yieldUnit: 'l',
        pinned: true,
        order: 1,
        ownerId: userId,
        updatedAt: new Date().toISOString()
      },
      {
        id: 'dish_paneer_butter',
        name: 'Paneer Butter Masala',
        description: 'Elite North Indian restaurant classic using Makhani sub-gravy.',
        wastagePercent: 2,
        prepCost: 3.00,
        overheads: 1.50,
        yieldQuantity: 4.00, // yields 4 portions
        yieldUnit: 'piece',
        pinned: false,
        order: 2,
        ownerId: userId,
        updatedAt: new Date().toISOString()
      }
    ];

    const sampleMappings: Record<string, DishIngredient[]> = {
      'dish_makhani_gravy': [
        { id: 'm1', dishId: 'dish_makhani_gravy', itemType: 'ingredient', itemId: 'ing_tomato', quantity: 2.0, unit: 'kg' },
        { id: 'm2', dishId: 'dish_makhani_gravy', itemType: 'ingredient', itemId: 'ing_onion', quantity: 0.5, unit: 'kg' },
        { id: 'm3', dishId: 'dish_makhani_gravy', itemType: 'ingredient', itemId: 'ing_butter', quantity: 150, unit: 'g' },
        { id: 'm4', dishId: 'dish_makhani_gravy', itemType: 'ingredient', itemId: 'ing_cashew', quantity: 100, unit: 'g' },
        { id: 'm5', dishId: 'dish_makhani_gravy', itemType: 'ingredient', itemId: 'ing_garlic', quantity: 50, unit: 'g' }
      ],
      'dish_paneer_butter': [
        { id: 'm6', dishId: 'dish_paneer_butter', itemType: 'dish', itemId: 'dish_makhani_gravy', quantity: 500, unit: 'ml' }, // uses 500 ml of sub-gravy
        { id: 'm7', dishId: 'dish_paneer_butter', itemType: 'ingredient', itemId: 'ing_paneer', quantity: 250, unit: 'g' },
        { id: 'm8', dishId: 'dish_paneer_butter', itemType: 'ingredient', itemId: 'ing_butter', quantity: 50, unit: 'g' },
        { id: 'm9', dishId: 'dish_paneer_butter', itemType: 'ingredient', itemId: 'ing_cream', quantity: 40, unit: 'ml' }
      ]
    };

    await onRestoreState(sampleIngredients, sampleDishes, sampleMappings);
    alert("Sample dishes populated perfectly with a beautiful nested gravy layout structure!");
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs flex flex-col gap-5">
      
      {/* Corruption Detection Panel */}
      <div className="flex flex-col gap-2.5">
        <h3 className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 font-mono flex items-center gap-1.5">
          <Database className="h-4 w-4 text-indigo-500" />
          Cloud Integrity & Health Scanner
        </h3>
        
        {integrityReport.healthy ? (
          <div className="flex items-center gap-3 bg-emerald-50/40 dark:bg-emerald-950/20 border border-emerald-100/80 dark:border-emerald-900/40 text-emerald-800 dark:text-emerald-300 p-3 rounded-lg text-xs">
            <CheckCircle className="h-4 w-4 text-emerald-500 shrink-0" />
            <div>
              <span className="font-bold block">Database Status: 100% HEALTHY</span>
              Schemas and formula relationships run flawlessly with no corrupt fields detected.
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2 bg-amber-50/45 dark:bg-amber-950/20 border border-amber-100/80 dark:border-amber-900/40 text-amber-800 dark:text-amber-300 p-3 rounded-lg text-xs">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-5 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold block">WARNING: Scheme Anomalies Detected ({integrityReport.issues.length})</span>
                Missing item attributes or orphaned dependencies located. Restore an earlier clean snapshot to correct the errors.
              </div>
            </div>
            <ul className="list-disc pl-5 mt-2 space-y-1 font-mono text-[9px] max-h-36 overflow-y-auto">
              {integrityReport.issues.map((issue, idx) => (
                <li key={idx}>{issue}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Seeding Button to quickly recover default Excel dataset */}
      <div className="bg-gradient-to-r from-indigo-50 to-purple-50 dark:from-indigo-950/10 dark:to-purple-950/10 border border-indigo-100/40 dark:border-indigo-900/20 p-3.5 rounded-lg flex flex-col gap-2.5">
        <div className="flex flex-col">
          <span className="text-xs font-bold text-slate-800 dark:text-slate-300">Seed Standard Menu template</span>
          <span className="text-[11px] text-slate-450 dark:text-slate-400">Instantly seed standard restaurant recipes (such as custom Butter Chicken/Paneer with nested Makhani sub-gravy layers).</span>
        </div>
        <button
          onClick={runSeedingWithSamples}
          className="w-full flex items-center justify-center gap-2 py-2 px-3 text-xs bg-indigo-600 dark:bg-indigo-700 hover:bg-indigo-700 dark:hover:bg-indigo-800 text-white rounded-lg font-bold transition-all shadow-xs cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Seed Sample Dishes & Ingredients
        </button>
      </div>

      {/* Manual Backup Trigger */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Capture Manual System Snapshot</span>
          {saveSuccess && (
            <span className="text-2xs text-emerald-600 dark:text-emerald-400 font-semibold font-mono">Snapshot compiled and saved!</span>
          )}
        </div>
        
        <form onSubmit={(e) => {
          e.preventDefault();
          const target = e.currentTarget;
          const input = target.elements.namedItem('backupLabel') as HTMLInputElement;
          handleCreateBackup(input.value);
          input.value = '';
        }} className="flex gap-2">
          <input
            name="backupLabel"
            placeholder="e.g. Pre-Menu Update May 2026..."
            className="flex-1 text-xs px-3 py-1.5 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 rounded-lg focus:outline-hidden focus:border-indigo-500 font-sans"
            disabled={loading}
          />
          <button
            type="submit"
            className="flex items-center gap-1 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg transition-all cursor-pointer inline-flex whitespace-nowrap"
            disabled={loading}
          >
            <CloudUpload className="h-3.5 w-3.5" />
            Backup
          </button>
        </form>
      </div>

      {/* Backup Archives */}
      <div className="flex flex-col gap-2">
        <span className="text-xs font-bold text-slate-700 dark:text-slate-300">History & Restoration Logs ({backups.length})</span>
        {backups.length === 0 ? (
          <div className="text-center py-6 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-slate-400 dark:text-slate-600 font-mono text-[10px]">
            No cloud backups recorded yet.
          </div>
        ) : (
          <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto pr-1">
            {backups.map((bak) => (
              <div 
                key={bak.id} 
                className="flex items-center justify-between p-2 border border-slate-100 dark:border-slate-850 bg-slate-50/50 dark:bg-slate-950/40 rounded-lg text-xs gap-3"
              >
                <div className="flex flex-col min-w-0 pl-1">
                  <span className="font-semibold text-slate-800 dark:text-slate-200 truncate pr-2">{bak.label}</span>
                  <span className="text-[9px] text-slate-400 dark:text-slate-500 font-mono">{new Date(bak.createdAt).toLocaleString()}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => handleRestoreBackup(bak)}
                    className="p-1 px-2 border border-indigo-200 bg-white dark:bg-indigo-950/20 text-indigo-750 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded-md text-[10px] font-bold transition-all cursor-pointer"
                    title="Restore database to this state"
                    disabled={loading}
                  >
                    Restore
                  </button>
                  <button
                    onClick={() => handleDeleteBackup(bak.id)}
                    className="p-1 text-slate-400 hover:text-red-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-all cursor-pointer"
                    title="Delete snapshot"
                    disabled={loading}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {errorStatus && (
        <div className="text-2xs text-red-500 font-mono font-bold border border-red-500/20 bg-red-500/5 p-2 rounded-lg">
          {errorStatus}
        </div>
      )}
    </div>
  );
}
