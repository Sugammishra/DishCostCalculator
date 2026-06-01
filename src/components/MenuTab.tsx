import { useState, useEffect } from 'react';
import { Dish, Ingredient } from '../types';
import { DishCostBreakdown } from '../utils/calcEngine';
import { 
  Search, 
  Percent, 
  Coins, 
  TrendingUp, 
  Utensils, 
  DollarSign, 
  Maximize2,
  FileSpreadsheet,
  Layers,
  Sparkles
} from 'lucide-react';

interface MenuTabProps {
  dishes: Dish[];
  calculatedCosts: Record<string, DishCostBreakdown>;
  dishMargins: Record<string, number>;
  onMarginChange: (dishId: string, margin: number) => void;
  defaultMargin: number;
}

export default function MenuTab({
  dishes,
  calculatedCosts,
  dishMargins,
  onMarginChange,
  defaultMargin
}: MenuTabProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [showBulkOnly, setShowBulkOnly] = useState<'all' | 'main' | 'bulk'>('main');

  // Filter dishes based on searched text and isBulk selection
  const filteredDishes = dishes.filter(dish => {
    const matchesSearch = dish.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          (dish.description || '').toLowerCase().includes(searchTerm.toLowerCase());
    
    if (!matchesSearch) return false;
    
    if (showBulkOnly === 'main') {
      return !dish.isBulk;
    } else if (showBulkOnly === 'bulk') {
      return dish.isBulk;
    }
    return true; // 'all'
  });

  // Calculate serving cost, selling price and profit
  const getDishDetails = (dish: Dish) => {
    const breakdown = calculatedCosts[dish.id];
    const servingCost = breakdown ? (breakdown.servingCost ?? breakdown.unitCost ?? 0) : 0;
    const margin = dishMargins[dish.id] !== undefined ? dishMargins[dish.id] : defaultMargin;
    
    let sellingPrice = 0;
    if (margin < 100) {
      sellingPrice = servingCost / (1 - margin / 105 ? margin / 100 : 1); // safe guide below
      sellingPrice = servingCost / (1 - margin / 100);
    }
    
    const profit = sellingPrice - servingCost;
    return {
      servingCost,
      margin,
      sellingPrice,
      profit
    };
  };

  // Export specific Menu Excel sheet
  const handleExportMenuCSV = () => {
    if (filteredDishes.length === 0) {
      alert("No dishes in the current filtered menu to export.");
      return;
    }

    const escapeCSV = (val: any) => {
      if (val === null || val === undefined) return '';
      const str = String(val);
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return '"' + str.replace(/"/g, '""') + '"';
      }
      return str;
    };

    let csvContent = "data:text/csv;charset=utf-8,";
    csvContent += "Dish Name,Type,Description,Serving Cost (INR),Target Margin %,Selling Price (INR),Target Profit (INR)\n";

    filteredDishes.forEach(dish => {
      const { servingCost, margin, sellingPrice, profit } = getDishDetails(dish);
      const dishType = dish.isBulk ? "Bulk Dish" : "Main Dish";
      csvContent += `${escapeCSV(dish.name)},${dishType},${escapeCSV(dish.description || '')},${servingCost.toFixed(2)},${margin}%,${sellingPrice.toFixed(2)},${profit.toFixed(2)}\n`;
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `restaurant_menu_pricing_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="flex flex-col gap-6 animate-fadeIn" id="menu-tab-container">
      
      {/* HEADER SECTION WITH STATS BENTO CARDS */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        
        {/* Card 1: Main Count */}
        <div className="bg-white dark:bg-slate-900 border border-slate-205 dark:border-slate-800 p-5 rounded-2xl flex items-center justify-between shadow-2xs">
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500 font-mono tracking-wider">Dishes on Menu</span>
            <span className="text-2xl font-black text-slate-800 dark:text-white font-sans">
              {dishes.filter(d => !d.isBulk).length}
            </span>
            <span className="text-[10px] text-slate-400 font-medium">Main courses and single servings</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-indigo-55 dark:bg-indigo-950/40 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shadow-3xs">
            <Utensils className="h-5 w-5" />
          </div>
        </div>

        {/* Card 2: Avg Food Cost Base */}
        <div className="bg-white dark:bg-slate-900 border border-slate-205 dark:border-slate-800 p-5 rounded-2xl flex items-center justify-between shadow-2xs">
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500 font-mono tracking-wider">Average Serving Cost</span>
            <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400 font-sans">
              {(() => {
                const mainDishes = dishes.filter(d => !d.isBulk);
                if (mainDishes.length === 0) return "₹0.00";
                const total = mainDishes.reduce((sum, d) => {
                  const bd = calculatedCosts[d.id];
                  return sum + (bd ? (bd.servingCost ?? bd.unitCost ?? 0) : 0);
                }, 0);
                return `₹${(total / mainDishes.length).toFixed(2)}`;
              })()}
            </span>
            <span className="text-[10px] text-slate-400 font-medium">Mean preparation cost of main menu</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-emerald-55 dark:bg-emerald-950/40 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shadow-3xs">
            <Coins className="h-5 w-5" />
          </div>
        </div>

        {/* Card 3: Selected Avg Profit Margin */}
        <div className="bg-white dark:bg-slate-900 border border-slate-205 dark:border-slate-800 p-5 rounded-2xl flex items-center justify-between shadow-2xs">
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500 font-mono tracking-wider">Ideal Food Cost Margin</span>
            <span className="text-2xl font-black text-amber-600 dark:text-amber-400 font-sans">
              {defaultMargin}%
            </span>
            <span className="text-[10px] text-slate-400 font-medium">Global default fallback setting</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-amber-55 dark:bg-amber-950/40 flex items-center justify-center text-amber-600 dark:text-amber-400 shadow-3xs">
            <TrendingUp className="h-5 w-5" />
          </div>
        </div>

      </div>

      {/* SEARCH AND FILTER COMPONENT */}
      <div className="bg-white dark:bg-slate-900 border border-slate-205 dark:border-slate-800 p-4 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-4 shadow-3xs">
        
        {/* Search input */}
        <div className="relative w-full sm:max-w-md">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search menu items by dish name or description..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-205 dark:border-slate-850 focus:border-indigo-500 dark:focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 rounded-xl text-xs font-semibold placeholder-slate-400 focus:outline-none transition-all"
          />
        </div>

        {/* Filters and export button */}
        <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
          
          {/* Active filter pills */}
          <div className="bg-slate-100 dark:bg-slate-950 p-1 rounded-xl flex items-center gap-1.5 border border-slate-205 dark:border-slate-850 shrink-0">
            <button
              onClick={() => setShowBulkOnly('main')}
              className={`px-3 py-1 text-[10px] font-bold rounded-lg transition-all capitalize ${
                showBulkOnly === 'main'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-3xs border border-slate-200 dark:border-slate-800'
                  : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
              }`}
            >
              Main Dishes
            </button>
            <button
              onClick={() => setShowBulkOnly('bulk')}
              className={`px-3 py-1 text-[10px] font-bold rounded-lg transition-all capitalize ${
                showBulkOnly === 'bulk'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-3xs border border-slate-200 dark:border-slate-800'
                  : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
              }`}
            >
              Bulk / Prep
            </button>
            <button
              onClick={() => setShowBulkOnly('all')}
              className={`px-3 py-1 text-[10px] font-bold rounded-lg transition-all capitalize ${
                showBulkOnly === 'all'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-3xs border border-slate-200 dark:border-slate-800'
                  : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
              }`}
            >
              All
            </button>
          </div>

          {/* Export Menu Tab Button */}
          <button
            onClick={handleExportMenuCSV}
            className="px-3 py-1.5 bg-slate-900 hover:bg-slate-850 dark:bg-indigo-650 dark:hover:bg-indigo-700 text-white rounded-xl text-[10px] font-bold cursor-pointer transition-all flex items-center gap-1.5 h-8 shrink-0 shadow-2xs"
            title="Download CSV costing for active menu"
          >
            <FileSpreadsheet className="h-3 w-3" />
            <span>Export Pricing Sheet</span>
          </button>

        </div>

      </div>

      {/* DISHES LIST FORMAT TABLE VIEW */}
      {filteredDishes.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-205 dark:border-slate-800 rounded-3xl p-12 text-center flex flex-col items-center justify-center gap-3 shadow-2xs">
          <Utensils className="h-10 w-10 text-slate-300 animate-pulse" />
          <span className="text-xs font-black uppercase text-slate-400 dark:text-slate-500 font-mono tracking-wider">No matching menu items found</span>
          <p className="text-[11px] text-slate-450 max-w-sm font-medium">
            Try adjusting translation terms or add new dishes to build up your active restaurant database catalogs.
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-205 dark:border-slate-800 rounded-3xl overflow-hidden shadow-2xs" id="menu-dishes-list">
          {/* Header row for larger screens */}
          <div className="hidden lg:grid lg:grid-cols-12 gap-4 px-6 py-4 bg-slate-50 dark:bg-slate-950 border-b border-slate-205 dark:border-slate-850 text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500 font-mono tracking-wider">
            <div className="col-span-4">Dish details</div>
            <div className="col-span-2 text-right">Portion Cost</div>
            <div className="col-span-3 px-4 text-center">Profit Margin Slider</div>
            <div className="col-span-3 text-right">Suggested Sale / Profit</div>
          </div>

          <div className="divide-y divide-slate-150 dark:divide-slate-850">
            {filteredDishes.map((dish) => {
              const { servingCost, margin, sellingPrice, profit } = getDishDetails(dish);

              return (
                <div 
                  key={dish.id} 
                  className="p-5 lg:px-6 lg:py-4 hover:bg-slate-50/55 dark:hover:bg-slate-955/20 transition-all flex flex-col lg:grid lg:grid-cols-12 lg:items-center gap-4 group"
                >
                  {/* Column 1: Dish details (Name, type, description) */}
                  <div className="col-span-4 flex flex-col gap-1 min-w-0 pr-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-sans font-extrabold text-[#2F1F35] dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors text-sm sm:text-base lg:text-sm">
                        {dish.name}
                      </span>
                      <span className={`px-2 py-0.5 text-[8px] font-black uppercase tracking-wider rounded-md font-mono border whitespace-nowrap ${
                        dish.isBulk 
                          ? 'bg-amber-50 dark:bg-amber-950/15 text-amber-600 border-amber-200/40 dark:border-amber-900/10' 
                          : 'bg-indigo-50 dark:bg-indigo-950/20 text-indigo-600 border-indigo-200/40 dark:border-indigo-900/15'
                      }`}>
                        {dish.isBulk ? 'Bulk / Prep' : 'Main course'}
                      </span>
                    </div>
                    {dish.description && (
                      <p className="text-[11px] text-slate-450 leading-relaxed font-semibold italic line-clamp-1">
                        "{dish.description}"
                      </p>
                    )}
                  </div>

                  {/* Column 2: Portion cost */}
                  <div className="col-span-2 flex justify-between lg:justify-end items-center lg:text-right gap-2 border-b lg:border-none pb-2 bg-slate-50/30 lg:bg-transparent px-3 py-1.5 lg:p-0 rounded-xl lg:rounded-none border-slate-100 dark:border-slate-850">
                    <span className="lg:hidden text-[9px] uppercase tracking-wider font-extrabold text-slate-400 font-mono">Portion Cost</span>
                    <div className="flex flex-col text-right">
                      <span className="text-xs sm:text-sm lg:text-xs font-black text-slate-705 dark:text-slate-300">
                        ₹{servingCost.toFixed(2)}
                      </span>
                      <span className="text-[9px] text-slate-400 font-medium font-mono">
                        {dish.isBulk ? `per portion` : `1 portion`}
                      </span>
                    </div>
                  </div>

                  {/* Column 3: Custom Editable Margin slider with deferred inputs */}
                  <div className="col-span-3 flex flex-col gap-1.5 px-0 lg:px-4 py-1 lg:py-0 border-b lg:border-none pb-3 lg:pb-0 border-slate-100 dark:border-slate-850">
                    <div className="flex items-center justify-between text-[10px] font-bold text-slate-450">
                      <span className="lg:hidden text-[9px] uppercase tracking-wider font-extrabold text-slate-405 font-mono">Profit Margin</span>
                      <span className="text-xs font-mono font-black text-indigo-600 dark:text-indigo-400">
                        {margin}% Profit
                      </span>
                    </div>
                    
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min="5"
                        max="95"
                        value={margin}
                        onChange={(e) => onMarginChange(dish.id, parseInt(e.target.value, 10))}
                        className="flex-1 accent-indigo-600 dark:accent-indigo-500 h-1 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer"
                      />
                      <div className="w-[64px] shrink-0">
                        <DeferredMarginInput 
                          dishId={dish.id} 
                          initialValue={margin} 
                          onChange={(val) => onMarginChange(dish.id, val)}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Column 4: Sale Suggestion and Net profits info */}
                  <div className="col-span-3 flex justify-between lg:justify-end items-center lg:text-right gap-2 pt-1 lg:pt-0 bg-emerald-50/10 lg:bg-transparent px-3 py-1.5 lg:p-0 rounded-xl lg:rounded-none">
                    <span className="lg:hidden text-[9px] uppercase tracking-wider font-extrabold text-slate-450 font-mono">Suggested Sale</span>
                    <div className="flex flex-col text-right">
                      <span className="text-xs sm:text-sm lg:text-xs font-black text-emerald-600 dark:text-emerald-400">
                        ₹{sellingPrice.toFixed(2)}
                      </span>
                      <span className="text-[9px] font-semibold text-emerald-600/80 dark:text-emerald-400/80 font-mono whitespace-nowrap">
                        +₹{profit.toFixed(2)} profit ({100 - margin}% food)
                      </span>
                    </div>
                  </div>

                </div>
              );
            })}
          </div>
        </div>
      )}

    </div>
  );
}

/**
 * Compliance to the Quality-of-Life Input Behaviors user rule:
 * - Deferred updates: Fully typeable text/number inputs must not invoke live React state triggers on every keystroke.
 * - Commit strictly on blur or Enter key press.
 * - Normalize malformed or empty inputs.
 */
interface DeferredMarginInputProps {
  dishId: string;
  initialValue: number;
  onChange: (val: number) => void;
}

function DeferredMarginInput({ dishId, initialValue, onChange }: DeferredMarginInputProps) {
  const [localVal, setLocalVal] = useState<string>(initialValue.toString());

  // Synchronize with external changes (e.g., slider movement updates input)
  useEffect(() => {
    setLocalVal(initialValue.toString());
  }, [initialValue]);

  const handleCommit = () => {
    const parsed = parseInt(localVal, 10);
    if (isNaN(parsed) || parsed < 5) {
      // Graceful normalization upon blur
      setLocalVal("5");
      onChange(5);
    } else if (parsed > 98) {
      setLocalVal("98");
      onChange(98);
    } else {
      onChange(parsed);
    }
  };

  return (
    <div className="relative flex items-center bg-slate-50 dark:bg-slate-950 border border-slate-205 dark:border-slate-850 rounded-lg">
      <input
        type="text"
        id={`deferred-margin-input-${dishId}`}
        value={localVal}
        onChange={(e) => {
          // Keep digits only to keep simple numeric typing clean
          const clean = e.target.value.replace(/\D/g, '');
          setLocalVal(clean);
        }}
        onBlur={handleCommit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            handleCommit();
            (e.target as HTMLInputElement).blur();
          }
        }}
        className="w-full text-center py-1.5 px-1 bg-transparent text-xs font-black font-mono focus:outline-none text-slate-750 dark:text-slate-300 focus:ring-1 focus:ring-indigo-500 rounded-lg"
      />
      <span className="absolute right-1 text-[8px] font-black font-mono text-slate-400 select-nonepointer-events-none pr-1">%</span>
    </div>
  );
}
