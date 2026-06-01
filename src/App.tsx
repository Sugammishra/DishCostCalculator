/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { collection, getDocs, doc, setDoc, deleteDoc, query, where } from 'firebase/firestore';
import { 
  auth, 
  db, 
  signInWithGoogle, 
  logout, 
  testConnection,
  handleFirestoreError 
} from './firebase';
import { Ingredient, Dish, DishIngredient, OperationType } from './types';
import { calculateAllDishCosts, DishCostBreakdown } from './utils/calcEngine';

// Components
import IngredientList from './components/IngredientList';
import DishBuilder from './components/DishBuilder';
import BackupRestore from './components/BackupRestore';
import MenuTab from './components/MenuTab';
// ThemeToggle removed to keep light mode only

// Icons
import { 
  UtensilsCrossed, 
  User as UserIcon, 
  LogOut, 
  ShieldAlert, 
  Database,
  Download,
  X,
  Eye
} from 'lucide-react';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [userRole, setUserRole] = useState<'admin' | 'viewer'>('admin');
  const [signingIn, setSigningIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Database Cache State
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [mappings, setMappings] = useState<Record<string, DishIngredient[]>>({});
  const [dataLoading, setDataLoading] = useState(false);

  // Main navigation tab ('recipes' | 'ingredients' | 'menu')
  const [activeTab, setActiveTab2] = useState<'recipes' | 'ingredients' | 'menu'>('recipes');

  // Interactive menu profit margin overrides mapping and fallback
  const [defaultMargin, setDefaultMargin] = useState<number>(() => {
    const saved = localStorage.getItem('recipeCostSelectedMargin');
    return saved ? parseInt(saved, 10) : 30;
  });

  const [dishMargins, setDishMargins] = useState<Record<string, number>>(() => {
    const saved = localStorage.getItem('dish_margins_map');
    return saved ? JSON.parse(saved) : {};
  });

  const handleDishMarginChange = (dishId: string, margin: number) => {
    const next = { ...dishMargins, [dishId]: margin };
    setDishMargins(next);
    localStorage.setItem('dish_margins_map', JSON.stringify(next));
  };

  // Cloud Backups Modal dialog active state
  const [isBackupOpen, setIsBackupOpen] = useState(false);

  // Live computed cost mappings cached
  const [calculatedCosts, setCalculatedCosts] = useState<Record<string, DishCostBreakdown>>({});
  const [activeSelectedDishId, setActiveSelectedDishId] = useState<string | null>(null);

  const handleSignInWithGoogle = async () => {
    if (signingIn) return;
    setSigningIn(true);
    setLoginError(null);
    try {
      await signInWithGoogle();
    } catch (error: any) {
      let msg = 'An authentication error occurred. Please try again.';
      if (error && error.code) {
        if (error.code === 'auth/cancelled-popup-request') {
          msg = 'The current login request was cancelled or popup closed. Please try again.';
        } else if (error.code === 'auth/popup-closed-by-user') {
          msg = 'The sign-in popup was closed before completing authentication. Please click Login again.';
        } else if (error.code === 'auth/popup-blocked') {
          msg = 'Your browser blocked the popup. Please enable popup permissions and retry.';
        } else {
          msg = error.message || String(error);
        }
      } else if (error && error.message) {
        if (error.message.includes('cancelled-popup-request')) {
          msg = 'The login popup request was interrupted. Please open the login popup window again.';
        } else {
          msg = error.message;
        }
      }
      setLoginError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  // Monitor Auth state change
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthLoading(false);
      if (currentUser) {
        testConnection();
        fetchUserData(currentUser.uid);
      }
    });
    return () => unsub();
  }, []);

  // Recalculate costings on state changes
  useEffect(() => {
    if (dishes.length >= 0) {
      const results = calculateAllDishCosts(dishes, ingredients, mappings);
      setCalculatedCosts(results);
    }
  }, [ingredients, dishes, mappings]);

  // Synchronize defaultMargin and dishMargins on activeTab switching
  useEffect(() => {
    const saved = localStorage.getItem('recipeCostSelectedMargin');
    if (saved) {
      const parsed = parseInt(saved, 10);
      if (!isNaN(parsed)) {
        setDefaultMargin(parsed);
      }
    }
    const savedMap = localStorage.getItem('dish_margins_map');
    if (savedMap) {
      try {
        setDishMargins(JSON.parse(savedMap));
      } catch (e) {
        console.error(e);
      }
    }
  }, [activeTab]);

  // Read entire user dataset from Firestore
  const fetchUserData = async (uid: string) => {
    setDataLoading(true);
    try {
      // 1. Fetch Ingredients
      const qIng = query(collection(db, 'ingredients'), where('ownerId', '==', uid));
      const ingSnap = await getDocs(qIng);
      const activeIngredients: Ingredient[] = [];
      ingSnap.forEach((docSnap) => {
        const item = docSnap.data();
        let unit = item.unit || "kg";
        if (!unit || /^\d+$/.test(unit) || !isNaN(Number(unit))) {
          unit = "kg";
        }
        activeIngredients.push({ id: docSnap.id, ...item, unit } as Ingredient);
      });

      // 2. Fetch Dishes
      const qDish = query(collection(db, 'dishes'), where('ownerId', '==', uid));
      const dishSnap = await getDocs(qDish);
      const activeDishes: Dish[] = [];
      const currentMappings: Record<string, DishIngredient[]> = {};

      for (const dishDoc of dishSnap.docs) {
        const dishId = dishDoc.id;
        activeDishes.push({ id: dishId, ...dishDoc.data() } as Dish);

        const mappingSnap = await getDocs(collection(db, 'dishes', dishId, 'ingredients'));
        const mappingsList: DishIngredient[] = [];
        mappingSnap.forEach((mDoc) => {
          mappingsList.push({ id: mDoc.id, ...mDoc.data() } as DishIngredient);
        });
        currentMappings[dishId] = mappingsList;
      }

      setIngredients(activeIngredients);
      setDishes(activeDishes);
      setMappings(currentMappings);
      
      if (activeDishes.length > 0) {
        setActiveSelectedDishId(activeDishes[0].id);
      }
    } catch (err) {
      console.error("Failed loading data:", err);
      handleFirestoreError(err, OperationType.GET, 'ingredients_and_dishes_fetch');
    } finally {
      setDataLoading(false);
    }
  };

  const handleRestoreState = async (
    restoredIngredients: Ingredient[],
    restoredDishes: Dish[],
    restoredMappings: Record<string, DishIngredient[]>
  ) => {
    if (!user) return;
    setDataLoading(true);

    try {
      // 1. Delete existing ingredients
      const qIng = query(collection(db, 'ingredients'), where('ownerId', '==', user.uid));
      const oldIngSnap = await getDocs(qIng);
      await Promise.all(oldIngSnap.docs.map(d => deleteDoc(doc(db, 'ingredients', d.id))));

      // 2. Delete existing dishes
      const qDish = query(collection(db, 'dishes'), where('ownerId', '==', user.uid));
      const oldDishSnap = await getDocs(qDish);
      for (const d of oldDishSnap.docs) {
        const mSnap = await getDocs(collection(db, 'dishes', d.id, 'ingredients'));
        await Promise.all(mSnap.docs.map(sub => deleteDoc(doc(db, 'dishes', d.id, 'ingredients', sub.id))));
        await deleteDoc(doc(db, 'dishes', d.id));
      }

      // 3. Write restored ingredients
      await Promise.all(
        restoredIngredients.map(ing => setDoc(doc(db, 'ingredients', ing.id), { ...ing, ownerId: user.uid }))
      );

      // 4. Write restored dishes
      for (const dish of restoredDishes) {
        await setDoc(doc(db, 'dishes', dish.id), { ...dish, ownerId: user.uid });
        const subItems = restoredMappings[dish.id] || [];
        await Promise.all(
          subItems.map(item => setDoc(doc(db, 'dishes', dish.id, 'ingredients', item.id), item))
        );
      }

      await fetchUserData(user.uid);
      setIsBackupOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'restore_migration_point');
    } finally {
      setDataLoading(false);
    }
  };

  const handleIngredientsChange = (newIngredients: Ingredient[]) => {
    setIngredients(newIngredients);
  };

  const handleDishesChange = (
    newIngredients: Ingredient[],
    newDishes: Dish[],
    newMappings: Record<string, DishIngredient[]>
  ) => {
    setIngredients(newIngredients);
    setDishes(newDishes);
    setMappings(newMappings);
  };

  // Excel / CSV Export Builder
  const handleExportCSV = () => {
    const escapeCSV = (val: any) => {
      if (val === null || val === undefined) return '';
      const str = String(val);
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return '"' + str.replace(/"/g, '""') + '"';
      }
      return str;
    };

    if (activeTab === 'ingredients') {
      if (ingredients.length === 0) {
        alert("No ingredients available to export.");
        return;
      }

      let csvContent = "";
      const headers = [
        "Ingredient ID",
        "Ingredient Name",
        "Base Unit",
        "Cost Per Unit (INR)",
        "Pinned Status",
        "Last Updated"
      ];
      csvContent += headers.join(",") + "\n";

      ingredients.forEach(ing => {
        const row = [
          escapeCSV(ing.id),
          escapeCSV(ing.name),
          escapeCSV(ing.unit),
          ing.pricePerUnit.toFixed(2),
          ing.pinned ? "Yes" : "No",
          escapeCSV(ing.updatedAt || '')
        ];
        csvContent += row.join(",") + "\n";
      });

      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", `ingredients_costings_report_${new Date().toISOString().split('T')[0]}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return;
    }

    if (activeTab === 'menu') {
      if (dishes.length === 0) {
        alert("No dishes available to export.");
        return;
      }

      const customMarginsMapStr = localStorage.getItem('dish_margins_map');
      const customMarginsMap = customMarginsMapStr ? JSON.parse(customMarginsMapStr) : {};

      let csvContent = "";
      const headers = [
        "Dish Name",
        "Type",
        "Description",
        "Portion Cost (INR)",
        "Target Margin %",
        "Selling Price (INR)",
        "Target Profit (INR)"
      ];
      csvContent += headers.join(",") + "\n";

      dishes.filter(d => !d.isBulk).forEach(dish => {
        const breakdown = calculatedCosts[dish.id];
        const servingCost = breakdown ? (breakdown.servingCost ?? breakdown.unitCost ?? 0) : 0;
        const margin = customMarginsMap[dish.id] !== undefined ? customMarginsMap[dish.id] : defaultMargin;
        const getSellPrice = (cost: number, marginPercent: number) => {
          if (marginPercent >= 100) return 0;
          return cost / (1 - marginPercent / 100);
        };
        const sellingPrice = getSellPrice(servingCost, margin);
        const profit = sellingPrice - servingCost;
        const dishType = dish.isBulk ? "Bulk Dish" : "Main Dish";

        const row = [
          escapeCSV(dish.name),
          escapeCSV(dishType),
          escapeCSV(dish.description || ''),
          servingCost.toFixed(2),
          `${margin}%`,
          sellingPrice.toFixed(2),
          profit.toFixed(2)
        ];
        csvContent += row.join(",") + "\n";
      });

      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", `restaurant_menu_pricing_${new Date().toISOString().split('T')[0]}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return;
    }

    if (dishes.length === 0) {
      alert("No dishes available to export.");
      return;
    }

    const savedMarginStr = localStorage.getItem('recipeCostSelectedMargin');
    const selectedMargin = savedMarginStr ? parseInt(savedMarginStr, 10) : 30;

    const customMarginsMapStr = localStorage.getItem('dish_margins_map');
    const customMarginsMap = customMarginsMapStr ? JSON.parse(customMarginsMapStr) : {};

    let csvContent = "";
    const headers = [
      "Dish Name",
      "Category",
      "Wastage %",
      "Prep Cost (INR)",
      "Overheads (INR)",
      "Yield / Servings Count",
      "Yield Unit",
      "Total Recipe Cost (INR)",
      "Single Portion Cost (INR)",
      "Target Margin %",
      "Selling Price (INR)",
      "Calculated Profit (INR)",
      "Material Name",
      "Material Type",
      "Material Quantity Used",
      "Material Unit Used",
      "Material Cost Contribution (INR)"
    ];
    csvContent += headers.join(",") + "\n";

    dishes.forEach(dish => {
      const breakdown = calculatedCosts[dish.id];
      const totalCost = breakdown ? breakdown.totalCost : 0;
      const servingCost = breakdown ? (breakdown.servingCost ?? 0) : 0;
      const category = dish.isBulk ? "Bulk Dish" : "Main Dish";
      const wastage = dish.wastagePercent ?? 0;
      const prep = dish.prepCost ?? 0;
      const overheads = dish.overheads ?? 0;
      
      const yieldQty = dish.isBulk ? (dish.servingsCount ?? 1) : (dish.yieldQuantity || 1);
      const yieldUnit = dish.isBulk ? "servings" : (dish.yieldUnit || 'portion');

      const getSellPrice = (cost: number, marginPercent: number) => {
        if (marginPercent >= 100) return 0;
        return cost / (1 - marginPercent / 100);
      };

      const actualMargin = customMarginsMap[dish.id] !== undefined ? customMarginsMap[dish.id] : selectedMargin;
      const sellingPrice = getSellPrice(servingCost, actualMargin);
      const profit = sellingPrice - servingCost;

      const baseRowCells = [
        escapeCSV(dish.name),
        escapeCSV(category),
        wastage,
        prep,
        overheads,
        yieldQty,
        escapeCSV(yieldUnit),
        totalCost.toFixed(2),
        servingCost.toFixed(2),
        `${actualMargin}%`,
        sellingPrice.toFixed(2),
        profit.toFixed(2)
      ];

      if (breakdown && breakdown.ingredientDetails && breakdown.ingredientDetails.length > 0) {
        breakdown.ingredientDetails.forEach(detail => {
          const detailRowCells = [
            ...baseRowCells,
            escapeCSV(detail.name),
            escapeCSV(detail.itemType === 'dish' ? 'Sub-Dish' : 'Raw Ingredient'),
            detail.requestedQuantity,
            escapeCSV(detail.requestedUnit),
            detail.calculatedCost.toFixed(2)
          ];
          csvContent += detailRowCells.join(",") + "\n";
        });
      } else {
        const emptyRowCells = [
          ...baseRowCells,
          "",
          "",
          "",
          "",
          ""
        ];
        csvContent += emptyRowCells.join(",") + "\n";
      }
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `comprehensive_dish_costings_report_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Display connecting message
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center font-sans">
        <div className="flex flex-col items-center gap-4 animate-pulse">
          <UtensilsCrossed className="h-8 w-8 text-indigo-600 dark:text-indigo-400 animate-spin" />
          <span className="text-xs font-black uppercase tracking-widest text-[#9C6D72] dark:text-[#A5ACC8] font-mono select-none">
            Initializing RecipeCost Engine...
          </span>
        </div>
      </div>
    );
  }

  // Google Authentication Gate
  if (!user) {
    return (
      <div className="bg-slate-50 text-slate-900 min-h-screen flex items-center justify-center p-4 font-sans">
        <div className="w-full max-w-md bg-white dark:bg-slate-905 rounded-3xl border border-slate-200 dark:border-slate-800 p-8 shadow-xl flex flex-col gap-6 animate-scaleUp">
          <div className="flex flex-col items-center text-center gap-2">
            <div className="p-3.5 bg-indigo-50 dark:bg-slate-900 rounded-2xl border border-indigo-100/40 dark:border-slate-800">
              <UtensilsCrossed className="h-8 w-8 text-indigo-650 dark:text-indigo-400" />
            </div>
            <h1 className="text-2xl font-black tracking-tight mt-1 text-slate-850 dark:text-white">
              RecipeCost
            </h1>
            <p className="text-xs text-[#9C6D72] dark:text-slate-400 max-w-xs leading-relaxed font-medium">
              Enterprise cost calculator for professional kitchens. Easily track raw material pricing, sub-recipes, wastage allowances, and profit margins.
            </p>
          </div>

          <div className="border border-indigo-100/40 dark:border-slate-800 bg-indigo-50/10 dark:bg-slate-900/35 p-4 rounded-2xl flex flex-col gap-2.5">
            <span className="text-[10px] uppercase font-bold tracking-wider text-indigo-700 dark:text-indigo-400 font-mono">Authentication Needed</span>
            <span className="text-2s text-[#9C6D72] dark:text-slate-405 leading-relaxed font-medium">
              Sign in securely to establish automatic database syncs and isolate your food cost configurations.
            </span>
          </div>

          {loginError && (
            <div className="p-3 bg-red-50 dark:bg-red-950/20 border border-red-100 dark:border-red-900/30 text-red-800 dark:text-red-300 rounded-xl text-xs flex items-start gap-2 animate-shake">
              <ShieldAlert className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
              <div className="flex flex-col min-w-0">
                <span className="font-extrabold uppercase text-[9px] font-mono tracking-wider">Authentication Error</span>
                <p className="text-[11px] leading-relaxed select-text font-medium">{loginError}</p>
              </div>
            </div>
          )}

          <button
            onClick={handleSignInWithGoogle}
            disabled={signingIn}
            className={`w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-black rounded-2xl text-xs sm:text-sm shadow-md hover:shadow-lg transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-95 ${
              signingIn ? 'opacity-60 cursor-not-allowed' : ''
            }`}
          >
            {signingIn ? (
              <>
                <div className="w-4.5 h-4.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                Sign in in progress...
              </>
            ) : (
              'Authenticate with Google Login'
            )}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-slate-50 text-slate-900 min-h-screen font-sans flex flex-col">
      
      {/* PERFECT NAVBAR REDESIGN */}
      <header className="h-16 sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-6 flex items-center justify-between gap-4 transition-colors">
        
        {/* Left Side branding + inline Tab selection */}
        <div className="flex items-center gap-7">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-indigo-600 dark:bg-indigo-700 rounded-lg flex items-center justify-center text-white shrink-0 shadow-sm">
              <UtensilsCrossed className="h-4.5 w-4.5" />
            </div>
            <div className="flex flex-col leading-none">
              <span className="font-sans font-black text-sm sm:text-base tracking-tight text-slate-850 dark:text-white select-none">
                RecipeCost
              </span>
              <span className="text-[9px] text-[#9C6D72] dark:text-slate-450 font-sans tracking-tight font-medium mt-0.5">
                Restaurant Cost Manager
              </span>
            </div>
          </div>

          {/* Navigation tab bar directly embedded next to logo */}
          <div className="flex items-center gap-6 border-l border-slate-200 dark:border-slate-850 pl-6 h-8">
            <button
              onClick={() => setActiveTab2('recipes')}
              className={`text-xs font-black select-none cursor-pointer transition-all h-full flex items-center relative ${
                activeTab === 'recipes'
                  ? 'text-indigo-600 dark:text-indigo-400'
                  : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
              }`}
            >
              Dishes
              {activeTab === 'recipes' && (
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 dark:bg-indigo-400 rounded-full" />
              )}
            </button>
            <button
              onClick={() => setActiveTab2('ingredients')}
              className={`text-xs font-black select-none cursor-pointer transition-all h-full flex items-center relative ${
                activeTab === 'ingredients'
                  ? 'text-indigo-600 dark:text-indigo-400'
                  : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
              }`}
            >
              Ingredients
              {activeTab === 'ingredients' && (
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 dark:bg-indigo-400 rounded-full" />
              )}
            </button>
            <button
              onClick={() => setActiveTab2('menu')}
              className={`text-xs font-black select-none cursor-pointer transition-all h-full flex items-center relative ${
                activeTab === 'menu'
                  ? 'text-indigo-600 dark:text-indigo-400'
                  : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
              }`}
            >
              Menu
              {activeTab === 'menu' && (
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 dark:bg-indigo-400 rounded-full" />
              )}
            </button>
          </div>
        </div>

        {/* Right side buttons */}
        <div className="flex items-center gap-3">
          
          {/* Excel Export summary button */}
          <button
            onClick={handleExportCSV}
            className="px-3 py-1.5 border border-slate-205 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-350 hover:bg-slate-50 hover:scale-[1.01] rounded-lg text-2xs font-bold leading-none cursor-pointer transition-all flex items-center gap-1 shrink-0 h-8 shadow-3xs"
            title={activeTab === 'ingredients' ? "Download CSV Ingredients Catalog" : activeTab === 'menu' ? "Download CSV Menu Catalog" : "Download CSV Costing Sheet"}
          >
            <Download className="h-3 w-3" />
            {activeTab === 'ingredients' ? "↓ Extract Ingredients" : activeTab === 'menu' ? "↓ Extract Menu" : "↓ Excel"}
          </button>

          {/* Cloud Backups triggers modal dialog overlay */}
          <button
            onClick={() => setIsBackupOpen(true)}
            className="px-3 py-1.5 border border-slate-205 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-350 hover:bg-slate-50 hover:scale-[1.01] rounded-lg text-2xs font-bold leading-none cursor-pointer transition-all flex items-center gap-1 shrink-0 h-8 shadow-3xs"
            title="Manage snapshot backups"
          >
            <Database className="h-3 w-3" />
            Backups
          </button>

          {/* Theme option removed to keep light mode only */}

          {/* Optional: User Profile / Admin Mode Toggles tucked away on the far right */}
          <div className="flex items-center gap-1 border-l border-slate-200 dark:border-slate-800 pl-3 h-8 shrink-0">
            {/* Admin toggle */}
            <button
              onClick={() => setUserRole(userRole === 'admin' ? 'viewer' : 'admin')}
              className={`px-2 py-1 text-[9px] font-bold uppercase rounded-lg transition-all h-7 flex items-center cursor-pointer ${
                userRole === 'admin' 
                  ? 'bg-slate-100 text-slate-705 border border-slate-205' 
                  : 'bg-amber-500/10 text-amber-700 border border-amber-500/15'
              }`}
              title={userRole === 'admin' ? 'Chefs Mode Active' : 'Restricted view mode active'}
            >
              {userRole === 'admin' ? 'Chef' : 'Viewer'}
            </button>

            {/* Logout */}
            <button
              onClick={logout}
              className="p-1.5 border border-slate-205 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-955 text-slate-400 hover:text-red-500 cursor-pointer transition-all h-7 flex items-center justify-center shrink-0"
              title="logout"
            >
              <LogOut className="h-3 w-3" />
            </button>
          </div>
        </div>
      </header>

      {/* Role-based Banner indicator */}
      {userRole === 'viewer' && (
        <div className="bg-amber-500/10 border-b border-amber-500/20 text-amber-600 dark:text-amber-405 p-1.5 text-center text-xs font-bold flex items-center justify-center gap-1 select-none animate-fadeIn leading-none shrink-0">
          <Eye className="h-4.5 w-4.5 animate-bounce" />
          <span>Restricted Waiter View active. Modifications are locked. Click "Chef" on the navbar menu to unlock.</span>
        </div>
      )}

      {/* Main Container Screen */}
      <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 overflow-x-hidden">
        {dataLoading ? (
          <div className="h-[60vh] flex flex-col items-center justify-center gap-3">
            <div className="w-5 h-5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest font-mono">Loading data secure layers...</span>
          </div>
        ) : (
          <div className={userRole === 'viewer' ? 'pointer-events-none opacity-85' : ''}>
            {activeTab === 'recipes' && (
              <DishBuilder
                dishes={dishes}
                ingredients={ingredients}
                mappings={mappings}
                calculatedCosts={calculatedCosts}
                onStateRefresh={handleDishesChange}
                userId={user.uid}
              />
            )}

            {activeTab === 'ingredients' && (
              <IngredientList
                ingredients={ingredients}
                onIngredientsChange={handleIngredientsChange}
                userId={user.uid}
              />
            )}

            {activeTab === 'menu' && (
              <MenuTab
                dishes={dishes}
                calculatedCosts={calculatedCosts}
                dishMargins={dishMargins}
                onMarginChange={handleDishMarginChange}
                defaultMargin={defaultMargin}
              />
            )}
          </div>
        )}
      </main>

      {/* MODAL DIALOG OVERLAY: BACKUPS MANAGER (Hides it elegantly until needed!) */}
      {isBackupOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="w-full max-w-xl bg-white dark:bg-slate-905 rounded-3xl border border-slate-205 dark:border-slate-800 p-6 flex flex-col gap-4 shadow-xl">
            
            <div className="flex items-center justify-between border-b border-slate-150 dark:border-slate-800 pb-3 leading-none">
              <div className="flex flex-col">
                <span className="font-extrabold text-sm sm:text-base text-slate-850 dark:text-white flex items-center gap-1.5">
                  <Database className="h-4.5 w-4.5 text-indigo-600" />
                  Cloud Backups & Restore Manager
                </span>
                <span className="text-[10px] text-slate-400 font-mono mt-0.5">Persist snapshots safely on Firestore cloud</span>
              </div>
              <button
                type="button"
                onClick={() => setIsBackupOpen(false)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <BackupRestore
              currentIngredients={ingredients}
              currentDishes={dishes}
              currentMappings={mappings}
              onRestoreState={handleRestoreState}
              userId={user.uid}
            />

            <div className="flex justify-end border-t border-slate-150 dark:border-slate-805 pt-3.5">
              <button
                onClick={() => setIsBackupOpen(false)}
                className="px-4 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-150 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Close Backups
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Simple humbler Footer matching beautiful margins */}
      <footer className="h-10 border-t border-slate-200 dark:border-slate-850 flex items-center justify-between px-6 text-[9px] text-[#9C6D72] dark:text-slate-500 font-mono tracking-tight shrink-0 select-none">
        <span>UTC server timestamp synced</span>
        <span>RecipeCost cost engine active</span>
      </footer>

    </div>
  );
}
