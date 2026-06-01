/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef } from 'react';
import { doc, setDoc, deleteDoc } from 'firebase/firestore';
import { db, handleFirestoreError } from '../firebase';
import { Ingredient, OperationType } from '../types';
import { 
  Plus, 
  Trash2, 
  Pin, 
  Edit, 
  X, 
  Sparkle, 
  Search, 
  ArrowUpDown, 
  ChevronUp, 
  ChevronDown, 
  GripVertical,
  Upload,
  FileSpreadsheet,
  FileJson,
  AlertCircle,
  CheckCircle2,
  Download
} from 'lucide-react';

interface IngredientListProps {
  ingredients: Ingredient[];
  onIngredientsChange: (ingredients: Ingredient[]) => void;
  userId: string;
}

type SortOption = 'manual' | 'alpha-asc' | 'alpha-desc' | 'price-asc' | 'price-desc';

interface ParsedItem {
  name: string;
  pricePerUnit: number;
  unit: string;
}

export default function IngredientList({ ingredients, onIngredientsChange, userId }: IngredientListProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [sortOption, setSortOption] = useState<SortOption>(() => {
    return (localStorage.getItem('ingredient_sort_option') as SortOption) || 'alpha-asc';
  });

  // Inline/Modal Form State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingIngredient, setEditingIngredient] = useState<Ingredient | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<{
    title: string;
    message: string;
    onConfirm: () => void;
  } | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    unit: 'kg',
    pricePerUnit: '0',
  });
  const [formError, setFormError] = useState<string | null>(null);

  // Bulk Upload state
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [parsedItems, setParsedItems] = useState<ParsedItem[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [duplicateHandling, setDuplicateHandling] = useState<'merge' | 'replace'>('merge');
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Parse CSV function
  const parseCSV = (text: string): ParsedItem[] => {
    const lines = text.split(/\r?\n/).filter(line => line.trim().length > 0);
    if (lines.length === 0) return [];

    const parseLine = (line: string): string[] => {
      const result: string[] = [];
      let current = "";
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
          result.push(current.trim());
          current = "";
        } else {
          current += char;
        }
      }
      result.push(current.trim());
      return result;
    };

    const headers = parseLine(lines[0]).map(h => h.toLowerCase().replace(/["']/g, '').trim());
    let nameIdx = headers.findIndex(h => h.includes('name') || h.includes('item') || h === 'ingredient' || h === 'title');
    let priceIdx = headers.findIndex(h => h.includes('price') || h.includes('cost') || h.includes('rate') || h === 'value' || h.includes('per unit'));
    let unitIdx = headers.findIndex(h => h.includes('unit') || h === 'base');

    // Default indices if headers not detected
    if (nameIdx === -1) nameIdx = 0;
    if (priceIdx === -1) priceIdx = Math.min(1, headers.length - 1);
    if (unitIdx === -1) unitIdx = Math.min(2, headers.length - 1);

    const parsed: ParsedItem[] = [];
    const isHeaderRow = headers.some(h => 
      h === 'name' || h.includes('ingredient') || h === 'price' || h.includes('rate') || h === 'unit' || h.includes('cost') || h.includes('per unit')
    );
    const startRow = isHeaderRow ? 1 : 0;

    for (let i = startRow; i < lines.length; i++) {
      const cells = parseLine(lines[i]);
      if (cells.length === 0 || !cells[nameIdx]) continue;

      const rawName = cells[nameIdx].replace(/^["']|["']$/g, '').trim();
      if (!rawName) continue;

      const rawPrice = cells[priceIdx] || "0";
      const cleanPriceStr = rawPrice.replace(/[^0-9.]/g, ''); 
      const pricePerUnit = parseFloat(cleanPriceStr);
      
      const rawUnit = cells[unitIdx] || "kg";
      let unit = rawUnit.replace(/^["']|["']$/g, '').trim().toLowerCase() || "kg";
      if (!unit || unitIdx === priceIdx || /^\d+$/.test(unit) || !isNaN(Number(unit))) {
        unit = "kg";
      }

      parsed.push({
        name: rawName,
        pricePerUnit: isNaN(pricePerUnit) ? 0 : pricePerUnit,
        unit
      });
    }
    return parsed;
  };

  // Parse JSON function
  const parseJSON = (text: string): ParsedItem[] => {
    try {
      const data = JSON.parse(text);
      const list = Array.isArray(data) ? data : [data];
      const parsed: ParsedItem[] = [];

      for (const item of list) {
        if (typeof item !== 'object' || item === null) continue;
        
        const keys = Object.keys(item);
        let nameKey = keys.find(k => k.toLowerCase().includes('name') || k.toLowerCase().includes('title') || k.toLowerCase().includes('ingredient'));
        let priceKey = keys.find(k => k.toLowerCase().includes('price') || k.toLowerCase().includes('cost') || k.toLowerCase().includes('rate'));
        let unitKey = keys.find(k => k.toLowerCase().includes('unit'));

        const rawName = String(item[nameKey || 'name'] || '').trim();
        if (!rawName) continue;

        const rawPrice = item[priceKey || 'pricePerUnit'] || 0;
        const pricePerUnit = parseFloat(String(rawPrice).replace(/[^0-9.]/g, ''));
        let unit = String(item[unitKey || 'unit'] || 'kg').trim().toLowerCase();
        if (!unit || nameKey === unitKey || priceKey === unitKey || /^\d+$/.test(unit) || !isNaN(Number(unit))) {
          unit = "kg";
        }

        parsed.push({
          name: rawName,
          pricePerUnit: isNaN(pricePerUnit) ? 0 : pricePerUnit,
          unit
        });
      }
      return parsed;
    } catch (e: any) {
      throw new Error(`Invalid JSON: ${e.message}`);
    }
  };

  // Template Downloader
  const handleDownloadTemplate = () => {
    const csvContent = "data:text/csv;charset=utf-8," 
      + "Ingredient Name,Price per Unit,Base Unit\n"
      + "Tomato,40.00,kg\n"
      + "Aloo,35.00,kg\n"
      + "Paneer,350.00,kg\n"
      + "Fresh Cream,180.00,l\n"
      + "Butter,500.00,kg\n";
    
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "recipe_ingredients_template.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Drag and Drop & File loading handlers
  const processFile = (file: File) => {
    setUploadError(null);
    setParsedItems([]);

    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      if (!text) {
        setUploadError("Could not retrieve file content. Please check the file.");
        return;
      }

      try {
        let items: ParsedItem[] = [];
        if (file.name.endsWith('.json') || file.type === 'application/json') {
          items = parseJSON(text);
        } else {
          // Assume CSV
          items = parseCSV(text);
        }

        if (items.length === 0) {
          setUploadError("No valid rows could be imported from this file. Ensure your headers or order match: Name, Price, Unit.");
        } else {
          setParsedItems(items);
        }
      } catch (err: any) {
        setUploadError(err.message || "An error occurred while parsing. Please check format.");
      }
    };

    reader.onerror = () => {
      setUploadError("Failed reading file.");
    };

    reader.readAsText(file);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processFile(e.target.files[0]);
    }
  };

  // Bulk Commit and merge saving
  const handleCommitImport = async () => {
    if (parsedItems.length === 0) return;
    setIsUploading(true);
    setUploadError(null);

    try {
      const nextOrderBase = ingredients.length > 0 ? Math.max(...ingredients.map(i => i.order ?? 0)) + 1 : 0;
      const updatedList = [...ingredients];

      // Batch save or sequential save in Firestore
      // For firestore: we will prepare the write promises
      const writePromises = [];

      for (let index = 0; index < parsedItems.length; index++) {
        const parsed = parsedItems[index];
        
        // Find duplicate by case-insensitive name
        const duplicateIdx = updatedList.findIndex(
          item => item.name.toLowerCase().trim() === parsed.name.toLowerCase().trim()
        );

        if (duplicateIdx !== -1) {
          // Update duplicate pricing/unit
          const existing = updatedList[duplicateIdx];
          const updatedIng: Ingredient = {
            ...existing,
            pricePerUnit: parsed.pricePerUnit,
            unit: parsed.unit,
            updatedAt: new Date().toISOString()
          };
          updatedList[duplicateIdx] = updatedIng;
          writePromises.push(setDoc(doc(db, 'ingredients', existing.id), updatedIng));
        } else {
          // Create new ingredient
          const newId = `ing_${Date.now()}__${index}`;
          const newIng: Ingredient = {
            id: newId,
            name: parsed.name,
            unit: parsed.unit,
            pricePerUnit: parsed.pricePerUnit,
            pinned: false,
            order: nextOrderBase + index,
            ownerId: userId,
            updatedAt: new Date().toISOString()
          };
          updatedList.push(newIng);
          writePromises.push(setDoc(doc(db, 'ingredients', newId), newIng));
        }
      }

      await Promise.all(writePromises);
      onIngredientsChange(updatedList);
      setIsUploadOpen(false);
      setParsedItems([]);
    } catch (err: any) {
      console.error("Bulk upload failed:", err);
      setUploadError("Could not write all ingredients to Firestore. Connection interrupted.");
    } finally {
      setIsUploading(false);
    }
  };

  // Separate pinned/unpinned
  const pinnedIngredients = ingredients.filter(i => i.pinned);
  let unpinnedIngredients = ingredients.filter(i => !i.pinned);

  // Sorting unpinned
  if (sortOption === 'alpha-asc') {
    unpinnedIngredients.sort((a, b) => a.name.localeCompare(b.name));
  } else if (sortOption === 'alpha-desc') {
    unpinnedIngredients.sort((a, b) => b.name.localeCompare(a.name));
  } else if (sortOption === 'price-asc') {
    unpinnedIngredients.sort((a, b) => a.pricePerUnit - b.pricePerUnit);
  } else if (sortOption === 'price-desc') {
    unpinnedIngredients.sort((a, b) => b.pricePerUnit - a.pricePerUnit);
  } else {
    // manual 'order' sort
    unpinnedIngredients.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }

  const combinedIngredients = [...pinnedIngredients, ...unpinnedIngredients];

  const filteredIngredients = combinedIngredients.filter(ing =>
    ing.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleAddNewClick = () => {
    setEditingIngredient(null);
    setFormData({
      name: '',
      unit: 'kg',
      pricePerUnit: '',
    });
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleEditClick = (ing: Ingredient) => {
    setEditingIngredient(ing);
    let sanitizedUnit = ing.unit;
    if (!sanitizedUnit || /^\d+$/.test(sanitizedUnit) || !isNaN(Number(sanitizedUnit))) {
      sanitizedUnit = 'kg';
    }
    setFormData({
      name: ing.name,
      unit: sanitizedUnit,
      pricePerUnit: ing.pricePerUnit.toString(),
    });
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const priceNum = parseFloat(formData.pricePerUnit);
    const targetId = editingIngredient?.id || `ing_${Date.now()}`;

    if (!formData.name.trim()) {
      setFormError('Ingredient name is required.');
      return;
    }

    const hasDuplicate = ingredients.some(i => 
      i.id !== targetId && i.name.toLowerCase().trim() === formData.name.toLowerCase().trim()
    );
    if (hasDuplicate) {
      setFormError('An ingredient with this name already exists.');
      return;
    }
    if (isNaN(priceNum) || priceNum < 0) {
      setFormError('Price must be a valid positive rate.');
      return;
    }

    const nextOrder = editingIngredient?.order ?? (ingredients.length > 0 ? Math.max(...ingredients.map(i => i.order ?? 0)) + 1 : 0);

    const newIng: Ingredient = {
      id: targetId,
      name: formData.name.trim(),
      unit: formData.unit,
      pricePerUnit: priceNum,
      pinned: editingIngredient?.pinned ?? false,
      order: nextOrder,
      ownerId: userId,
      updatedAt: new Date().toISOString()
    };

    const path = `ingredients/${targetId}`;
    try {
      await setDoc(doc(db, 'ingredients', targetId), newIng);
      
      let updatedList = [];
      if (editingIngredient) {
        updatedList = ingredients.map(i => i.id === targetId ? newIng : i);
      } else {
        updatedList = [...ingredients, newIng];
      }

      onIngredientsChange(updatedList);
      setIsFormOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const handleDelete = (ingId: string, name: string) => {
    setConfirmConfig({
      title: "Delete ingredient?",
      message: `Are you sure you want to delete "${name}"? It will be permanently removed from all dishes containing it.`,
      onConfirm: async () => {
        const path = `ingredients/${ingId}`;
        try {
          await deleteDoc(doc(db, 'ingredients', ingId));
          onIngredientsChange(ingredients.filter(i => i.id !== ingId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
    });
  };

  const togglePin = async (ing: Ingredient) => {
    const updated: Ingredient = {
      ...ing,
      pinned: !ing.pinned,
      updatedAt: new Date().toISOString()
    };

    const path = `ingredients/${ing.id}`;
    try {
      await setDoc(doc(db, 'ingredients', ing.id), updated);
      onIngredientsChange(ingredients.map(i => i.id === ing.id ? updated : i));
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const moveUnpinnedItem = async (indexInUnpinned: number, direction: 'up' | 'down') => {
    if (sortOption !== 'manual') return;

    if (direction === 'up' && indexInUnpinned === 0) return;
    if (direction === 'down' && indexInUnpinned === unpinnedIngredients.length - 1) return;

    const swapIndex = direction === 'up' ? indexInUnpinned - 1 : indexInUnpinned + 1;
    
    const currentItem = unpinnedIngredients[indexInUnpinned];
    const swapItem = unpinnedIngredients[swapIndex];

    const currentOrder = currentItem.order ?? 0;
    const swapOrder = swapItem.order ?? 0;

    const updatedCurrent = { ...currentItem, order: swapOrder, updatedAt: new Date().toISOString() };
    const updatedSwap = { ...swapItem, order: currentOrder, updatedAt: new Date().toISOString() };

    try {
      await Promise.all([
        setDoc(doc(db, 'ingredients', currentItem.id), updatedCurrent),
        setDoc(doc(db, 'ingredients', swapItem.id), updatedSwap)
      ]);

      const newList = ingredients.map(i => {
        if (i.id === currentItem.id) return updatedCurrent;
        if (i.id === swapItem.id) return updatedSwap;
        return i;
      });
      onIngredientsChange(newList);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `ingredients/${currentItem.id}`);
    }
  };

  return (
    <div id="ingredients-workspace" className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs flex flex-col gap-5 max-w-4xl mx-auto">
      
      {/* Title Header */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col">
          <h2 className="text-sm font-black text-slate-850 dark:text-white flex items-center gap-1.5 font-sans tracking-tight uppercase leading-none">
            <Sparkle className="h-4 w-4 text-indigo-600 fill-indigo-600" />
            Master Ingredient Database
          </h2>
          <span className="text-[10px] text-slate-400 font-mono mt-1.5 leading-none">
            Raw materials available across all templates ({ingredients.length} items)
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            id="btn-upload-ingredients"
            onClick={() => {
              setParsedItems([]);
              setUploadError(null);
              setIsUploadOpen(true);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-205 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-950 text-slate-705 dark:text-slate-300 rounded-lg text-2xs sm:text-xs font-bold cursor-pointer transition-all active:scale-95 h-8 shadow-3xs shrink-0"
            title="Import ingredients from CSV/JSON file"
          >
            <Upload className="h-3.5 w-3.5 text-indigo-600" />
            <span className="hidden sm:inline">Bulk Import</span>
            <span className="inline sm:hidden">Import</span>
          </button>
          
          <button
            id="btn-add-ingredient"
            onClick={handleAddNewClick}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-2xs sm:text-xs font-bold cursor-pointer shadow-sm transition-all active:scale-95 h-8 shrink-0 animate-pulse"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Ingredient
          </button>
        </div>
      </div>

      {/* Database Filters / Options */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Search Input */}
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 animate-pulse" />
          <input
            id="ingredient-search"
            type="text"
            placeholder="Search raw items..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full text-xs pl-8 pr-3 py-2 border border-slate-205 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-805 dark:text-slate-200 rounded-lg focus:outline-hidden focus:border-indigo-505 focus:bg-white transition-all font-sans"
          />
        </div>

        {/* Sort Select */}
        <div className="flex items-center gap-2">
          <ArrowUpDown className="h-4 w-4 text-slate-400 shrink-0" />
          <select
            id="ingredient-sorting"
            value={sortOption}
            onChange={(e) => {
              const val = e.target.value as SortOption;
              setSortOption(val);
              localStorage.setItem('ingredient_sort_option', val);
            }}
            className="w-full text-xs px-2.5 py-2 border border-slate-205 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-205 rounded-lg focus:outline-hidden focus:border-indigo-550 transition-all font-sans cursor-pointer font-bold"
          >
            <option value="manual">Manual Order (Drag)</option>
            <option value="alpha-asc">Alphabetical (A - Z)</option>
            <option value="alpha-desc">Alphabetical (Z - A)</option>
            <option value="price-asc">Price: Low to High</option>
            <option value="price-desc">Price: High to Low</option>
          </select>
        </div>
      </div>

      {/* Inline Form Panel */}
      {isFormOpen && (
        <form 
          onSubmit={handleSave} 
          className="border border-indigo-100 dark:border-indigo-950/40 bg-indigo-50/10 dark:bg-indigo-950/5 p-5 rounded-2xl flex flex-col gap-4 animate-scaleUp"
        >
          <div className="flex items-center justify-between border-b border-indigo-100/50 pb-2 leading-none">
            <span className="text-xs font-black text-indigo-900 dark:text-indigo-400">
              {editingIngredient ? `Edit ${editingIngredient.name}` : 'Instantiate Master Raw ingredient'}
            </span>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="text-gray-450 hover:text-gray-700 dark:hover:text-gray-200 cursor-pointer p-0.5 rounded"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            {/* Name */}
            <div className="flex flex-col gap-1 sm:col-span-1">
              <label className="text-[9px] uppercase font-bold text-slate-405 dark:text-slate-500 font-mono">Ingredient Name</label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                placeholder="e.g. Tomato, Butter, Heavy Cream"
                className="text-xs px-3 py-2 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-805 dark:text-slate-250 rounded-lg focus:outline-hidden focus:border-indigo-500 font-semibold"
              />
            </div>

            {/* Base Unit */}
            <div className="flex flex-col gap-1">
              <label className="text-[9px] uppercase font-bold text-slate-405 dark:text-slate-500 font-mono">Base Unit</label>
              <select
                value={formData.unit}
                onChange={(e) => setFormData(prev => ({ ...prev, unit: e.target.value }))}
                className="text-xs px-2.5 py-2 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-805 dark:text-slate-150 rounded-lg focus:outline-hidden focus:border-indigo-500 font-medium cursor-pointer"
              >
                <option value="kg">kg (Kilogram)</option>
                <option value="g">g (Gram)</option>
                <option value="l">L (Liter)</option>
                <option value="ml">ml (Milliliter)</option>
                <option value="piece">piece (Individual count)</option>
                <option value="packet font-sans">packet</option>
              </select>
            </div>

            {/* Price per unit using formatted price symbol */}
            <div className="flex flex-col gap-1">
              <label className="text-[9px] uppercase font-bold text-slate-405 dark:text-slate-500 font-mono">Price (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={formData.pricePerUnit}
                onChange={(e) => setFormData(prev => ({ ...prev, pricePerUnit: e.target.value }))}
                placeholder="0.00"
                className="text-xs px-3 py-2 border border-slate-205 dark:border-slate-800 bg-white dark:bg-slate-955 text-slate-805 dark:text-slate-200 rounded-lg focus:outline-hidden focus:border-indigo-500 font-mono"
              />
            </div>
          </div>

          {formError && (
            <span className="text-[10px] text-red-500 font-bold font-mono leading-none">{formError}</span>
          )}

          <div className="flex justify-end gap-2 border-t border-indigo-100/30 pt-3">
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="px-3.5 py-1.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg text-2xs font-extrabold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-2xs font-black cursor-pointer shadow-sm"
            >
              Save Ingredient
            </button>
          </div>
        </form>
      )}

      {/* Ingredients Catalog List */}
      <div className="flex flex-col gap-2.5 max-h-[50vh] overflow-y-auto pr-0.5">
        {filteredIngredients.length === 0 ? (
          <div className="text-center py-20 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl text-slate-450 font-mono text-xs">
            No ingredients matched in active filter. Click "Add Ingredient" to create one.
          </div>
        ) : (
          filteredIngredients.map((ing, index) => {
            const unpinnedIdx = unpinnedIngredients.findIndex(ui => ui.id === ing.id);
            const isUnpinned = unpinnedIdx !== -1;

            return (
              <div
                key={ing.id}
                className={`group flex items-center justify-between p-3 border rounded-xl transition-all shadow-3xs hover:shadow-2xs ${
                  ing.pinned 
                    ? 'border-amber-200 dark:border-amber-900 bg-amber-50/10 dark:bg-amber-950/10' 
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/20 dark:bg-slate-950/10'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {isUnpinned && sortOption === 'manual' ? (
                    <div className="flex flex-col gap-0.5" onClick={e => e.stopPropagation()}>
                      <button 
                        onClick={() => moveUnpinnedItem(unpinnedIdx, 'up')}
                        disabled={unpinnedIdx === 0}
                        className="text-slate-400 hover:text-slate-650 disabled:opacity-30 disabled:pointer-events-none"
                      >
                        <ChevronUp className="h-3 w-3" />
                      </button>
                      <GripVertical className="h-4 w-4 text-slate-300 dark:text-slate-800 shrink-0 cursor-grab" />
                      <button 
                        onClick={() => moveUnpinnedItem(unpinnedIdx, 'down')}
                        disabled={unpinnedIdx === unpinnedIngredients.length - 1}
                        className="text-slate-400 hover:text-slate-650 disabled:opacity-30 disabled:pointer-events-none"
                      >
                        <ChevronDown className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <GripVertical className="h-4 w-4 text-slate-200 dark:text-slate-800 shrink-0 select-none" />
                  )}

                  <button
                    onClick={() => togglePin(ing)}
                    className={`p-1.5 rounded-lg border hover:scale-105 transition-all cursor-pointer shrink-0 ${
                      ing.pinned 
                        ? 'border-amber-150 bg-amber-100 text-amber-600' 
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-350 hover:text-slate-500'
                    }`}
                    title={ing.pinned ? 'Unpin ingredient' : 'Pin ingredient'}
                  >
                    <Pin className={`h-3 w-3 ${ing.pinned ? 'fill-amber-500' : ''}`} />
                  </button>

                  <div className="flex flex-col min-w-0">
                    <span className="font-extrabold text-xs sm:text-sm text-slate-800 dark:text-slate-100 truncate">
                      {ing.name}
                    </span>
                    <span className="text-[10px] text-orange-600 dark:text-orange-400 font-mono font-semibold mt-1">
                      ₹{ing.pricePerUnit.toFixed(2)} / {(/^\d+$/.test(ing.unit) || !isNaN(Number(ing.unit))) ? 'kg' : ing.unit}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => handleEditClick(ing)}
                    className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white transition-all cursor-pointer"
                    title="Edit name or price"
                  >
                    <Edit className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => handleDelete(ing.id, ing.name)}
                    className="p-1.5 hover:bg-red-50 dark:hover:bg-red-950/25 rounded-lg text-slate-300 hover:text-red-500 transition-all cursor-pointer"
                    title="Delete permanently"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* BULK FILE IMPORT MODAL */}
      {isUploadOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-905 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 flex flex-col gap-4 shadow-xl max-h-[90vh] overflow-y-auto">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3 leading-none">
              <div className="flex flex-col">
                <span className="font-extrabold text-sm sm:text-base text-slate-850 dark:text-white flex items-center gap-1.5">
                  <Upload className="h-4.5 w-4.5 text-indigo-600" />
                  Bulk Raw Ingredients Porter
                </span>
                <span className="text-[10px] text-slate-400 font-mono mt-0.5">Import CSV or JSON raw material catalogs with prices</span>
              </div>
              <button
                type="button"
                onClick={() => setIsUploadOpen(false)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-705 dark:hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Template & Schema Guidance */}
            <div className="bg-slate-50/55 dark:bg-slate-950/25 border border-slate-200 dark:border-slate-850 p-4 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
              <div className="flex flex-col gap-1">
                <span className="font-extrabold text-slate-850 dark:text-slate-200 uppercase text-[9px] font-mono tracking-wider">Required Schema Format</span>
                <p className="text-[11px] text-slate-450 leading-relaxed font-medium">CSV/JSON needs 3 key attributes: <strong className="text-indigo-650 dark:text-indigo-400 font-semibold">Name</strong>, <strong className="text-indigo-650 dark:text-indigo-400 font-semibold">Price/Cost</strong>, and <strong className="text-indigo-650 dark:text-indigo-400 font-semibold">Unit</strong> (e.g. kg, g, l, ml, piece).</p>
              </div>
              <button
                onClick={handleDownloadTemplate}
                className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-750 dark:text-slate-300 hover:bg-slate-50 rounded-lg text-2xs font-extrabold shrink-0 flex items-center gap-1 cursor-pointer transition-all h-8 shadow-3xs"
              >
                <Download className="h-3 w-3" />
                Get Sample CSV
              </button>
            </div>

            {/* Drag & Drop Zone */}
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-3 ${
                dragActive 
                  ? 'border-indigo-600 bg-indigo-50/10 dark:bg-indigo-950/20 shadow-inner' 
                  : 'border-slate-205 dark:border-slate-800 bg-slate-50/10 dark:bg-slate-950/10 hover:border-indigo-500 hover:bg-slate-50/30'
              }`}
            >
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                accept=".csv,.json"
                className="hidden"
              />
              <div className="p-3 bg-indigo-50 dark:bg-slate-950 rounded-2xl border border-indigo-100/55 dark:border-slate-800 text-indigo-600 shrink-0">
                <Upload className="h-6 w-6 animate-pulse" />
              </div>
              <div className="flex flex-col gap-1 max-w-xs">
                <span className="font-bold text-xs text-slate-800 dark:text-slate-100">
                  {dragActive ? "Drop your file here!" : "Select file from finder or drag & drop"}
                </span>
                <span className="text-[10px] text-slate-400 font-medium">Supports .csv or .json spreadsheet configurations</span>
              </div>
            </div>

            {/* Error Indicators */}
            {uploadError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/20 border border-red-100 dark:border-red-900/30 text-red-800 dark:text-red-355 rounded-xl text-xs flex items-start gap-2 animate-shake">
                <AlertCircle className="h-4 w-4 text-red-650 shrink-0 mt-0.5" />
                <div className="flex flex-col min-w-0">
                  <span className="font-extrabold uppercase text-[9px] font-mono tracking-wider">Parsing / Validation Error</span>
                  <p className="leading-relaxed select-text font-medium text-[11px]">{uploadError}</p>
                </div>
              </div>
            )}

            {/* Parsed Previews List */}
            {parsedItems.length > 0 && (
              <div className="flex flex-col gap-2 bg-slate-50/20 dark:bg-slate-950/10 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                <div className="flex items-center justify-between border-b border-slate-150 dark:border-slate-800 pb-2 mb-1 leading-none">
                  <span className="text-[10px] uppercase font-extrabold tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1 font-mono">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Recognized {parsedItems.length} raw ingredients to import
                  </span>
                  <div className="text-[9px] px-2 py-1 bg-indigo-50 dark:bg-slate-950 border border-indigo-150/50 dark:border-slate-800 text-indigo-700 dark:text-indigo-400 rounded font-bold uppercase font-mono select-none">
                    Existing entries will be updated
                  </div>
                </div>

                <div className="max-h-40 overflow-y-auto flex flex-col gap-1.5 pr-0.5 scrollbar-thin">
                  {parsedItems.map((item, idx) => (
                    <div key={idx} className="flex items-center justify-between py-1 px-2.5 bg-white dark:bg-slate-950 border border-slate-150 dark:border-slate-850 rounded-xl text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-100 truncate max-w-sm">
                        {item.name}
                      </span>
                      <span className="text-[10px] text-slate-500 font-mono font-medium">
                        ₹{item.pricePerUnit.toFixed(2)} / {item.unit}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Commit Footer Actions */}
            <div className="flex justify-end gap-2.5 border-t border-slate-150 dark:border-slate-800 pt-3.5">
              <button
                onClick={() => {
                  setIsUploadOpen(false);
                  setParsedItems([]);
                  setUploadError(null);
                }}
                className="px-4 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-150 text-slate-705 dark:text-slate-305 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleCommitImport}
                disabled={parsedItems.length === 0 || isUploading}
                className={`px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-black shadow-sm flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                  parsedItems.length === 0 || isUploading ? 'opacity-50 cursor-not-allowed pointer-events-none' : ''
                }`}
              >
                {isUploading ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    Importing to Firestore...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Commit Import ({parsedItems.length} items)
                  </>
                )}
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Custom Confirmation Modal */}
      {confirmConfig && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-[99999] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-sm w-full p-5 shadow-xl animate-fadeIn flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-full bg-red-50 dark:bg-red-950/30 text-red-500 shrink-0">
                <Trash2 className="h-5 w-5" />
              </div>
              <div className="flex flex-col gap-1">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 font-sans">
                  {confirmConfig.title}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-sans leading-relaxed">
                  {confirmConfig.message}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 mt-2">
              <button
                onClick={() => setConfirmConfig(null)}
                className="px-3.5 py-2 text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  confirmConfig.onConfirm();
                  setConfirmConfig(null);
                }}
                className="px-3.5 py-2 text-xs font-bold text-white bg-red-500 hover:bg-red-650 rounded-lg transition-all shadow-md cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
