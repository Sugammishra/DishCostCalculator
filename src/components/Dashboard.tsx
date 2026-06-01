/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { Ingredient, Dish, DishIngredient } from '../types';
import { DishCostBreakdown } from '../utils/calcEngine';
import * as XLSX from 'xlsx';
import { 
  BarChart, 
  Download, 
  TrendingUp, 
  Percent, 
  DollarSign, 
  PieChart, 
  Scale, 
  FileText,
  BadgeDollarSign,
  Briefcase
} from 'lucide-react';

interface DashboardProps {
  dishes: Dish[];
  ingredients: Ingredient[];
  mappings: Record<string, DishIngredient[]>;
  calculatedCosts: Record<string, DishCostBreakdown>;
}

export default function Dashboard({
  dishes,
  ingredients,
  mappings,
  calculatedCosts
}: DashboardProps) {
  const [foodCostMultiplier, setFoodCostMultiplier] = useState(() => {
    const savedMarginStr = localStorage.getItem('recipeCostSelectedMargin');
    if (savedMarginStr) {
      const margin = parseInt(savedMarginStr, 10);
      return 100 - margin;
    }
    return 30; // 30% default target food cost (70% profit margin)
  });
  const [activeTab, setActiveTab] = useState<'comparison' | 'margins' | 'export'>('comparison');
  const [customPrices, setCustomPrices] = useState<Record<string, string>>({});

  // Calculations lists
  const breakdowns = Object.values(calculatedCosts);

  // Suggested selling formula details
  const getSuggestedPrice = (unitCost: number) => {
    if (foodCostMultiplier <= 0) return 0;
    return unitCost / (foodCostMultiplier / 100);
  };

  const handlePriceChange = (dishId: string, value: string) => {
    setCustomPrices(prev => ({ ...prev, [dishId]: value }));
  };

  const getProfitMargin = (unitCost: number, customPriceStr: string) => {
    const price = parseFloat(customPriceStr);
    if (isNaN(price) || price <= 0) return 0;
    return ((price - unitCost) / price) * 100;
  };

  // EXPORT COMPLETE WORKBOOK USING XLSX
  const handleExportToExcel = () => {
    if (ingredients.length === 0 && dishes.length === 0) {
      alert("No data available to export yet. Add database items first.");
      return;
    }

    try {
      // Create Workbook
      const wb = XLSX.utils.book_new();

      const getSellPrice = (cost: number, marginPercent: number) => {
        if (marginPercent >= 100) return 0;
        return cost / (1 - marginPercent / 100);
      };

      const savedMarginStr = localStorage.getItem('recipeCostSelectedMargin');
      const selectedMargin = savedMarginStr ? parseInt(savedMarginStr, 10) : (100 - foodCostMultiplier);

      const customMarginsMapStr = localStorage.getItem('dish_margins_map');
      const customMarginsMap = customMarginsMapStr ? JSON.parse(customMarginsMapStr) : {};

      // Sheet 1: Master Ingredients
      const ingHeaders = [["Ingredient ID", "Ingredient Name", "Base Unit", "Price Per Base Unit (INR)", "Pinned Status"]];
      const ingRows = ingredients.map(ing => [
        ing.id,
        ing.name,
        ing.unit,
        ing.pricePerUnit,
        ing.pinned ? "Pinned" : "None"
      ]);
      const wsIng = XLSX.utils.aoa_to_sheet([...ingHeaders, ...ingRows]);
      XLSX.utils.book_append_sheet(wb, wsIng, "Ingredients Master");

      // Sheet 2: Master Dishes
      const dishHeaders = [[
        "Dish ID", 
        "Recipe Name", 
        "Category",
        "Description", 
        "Wastage allowance %", 
        "Labor Prep Cost (INR)", 
        "Overheads Rate (INR)", 
        "Serving Yield Qty", 
        "Yield Portion Unit", 
        "Total Recipe Cost (INR)", 
        "Single Portion Cost (INR)",
        "Target Margin %",
        "Selling Price (INR)",
        "Calculated Profit (INR)"
      ]];
      const dishRows = dishes.map(dish => {
        const bd = calculatedCosts[dish.id];
        const total = bd ? bd.totalCost : 0;
        const servingCost = bd ? (bd.servingCost ?? bd.unitCost) : 0;
        const category = dish.isBulk ? "Bulk Dish" : "Main Dish";
        
        const actualMargin = customMarginsMap[dish.id] !== undefined ? customMarginsMap[dish.id] : selectedMargin;
        const sellingPrice = getSellPrice(servingCost, actualMargin);
        const profit = sellingPrice - servingCost;

        return [
          dish.id,
          dish.name,
          category,
          dish.description || '',
          dish.wastagePercent ?? 0,
          dish.prepCost ?? 0,
          dish.overheads ?? 0,
          dish.isBulk ? (dish.servingsCount || 1) : (dish.yieldQuantity || 1),
          dish.isBulk ? "servings" : (dish.yieldUnit || 'portion'),
          total,
          servingCost,
          `${actualMargin}%`,
          sellingPrice,
          profit
        ];
      });
      const wsDishes = XLSX.utils.aoa_to_sheet([...dishHeaders, ...dishRows]);
      XLSX.utils.book_append_sheet(wb, wsDishes, "Dishes Summary");

      // Sheet 3: Recipe Mapping Detail
      const mappingHeaders = [[
        "Mapping Sub-document ID", 
        "Parent Recipe ID", 
        "Parent Recipe Name", 
        "Parent Category",
        "Parent Single Portion Cost (INR)",
        "Target Margin %",
        "Parent Selling Price (INR)",
        "Parent Calculated Profit (INR)",
        "Item Type (Ingredient/Dish)", 
        "Linked Item Name", 
        "Usage quantity Added", 
        "Usage Unit Used", 
        "Sub-cost Contribution (INR)"
      ]];
      const mappingRows: any[] = [];

      dishes.forEach(dish => {
        const bd = calculatedCosts[dish.id];
        if (bd) {
          const category = dish.isBulk ? "Bulk Dish" : "Main Dish";
          const servingCost = bd.servingCost ?? bd.unitCost;
          
          const actualMargin = customMarginsMap[dish.id] !== undefined ? customMarginsMap[dish.id] : selectedMargin;
          const sellingPrice = getSellPrice(servingCost, actualMargin);
          const profit = sellingPrice - servingCost;

          if (bd.ingredientDetails && bd.ingredientDetails.length > 0) {
            bd.ingredientDetails.forEach(detail => {
              mappingRows.push([
                detail.mappingId,
                dish.id,
                dish.name,
                category,
                servingCost,
                `${actualMargin}%`,
                sellingPrice,
                profit,
                detail.itemType === 'dish' ? 'Sub-Dish' : 'Raw Ingredient',
                detail.name,
                detail.requestedQuantity,
                detail.requestedUnit,
                detail.calculatedCost
              ]);
            });
          } else {
            mappingRows.push([
              "",
              dish.id,
              dish.name,
              category,
              servingCost,
              `${actualMargin}%`,
              sellingPrice,
              profit,
              "",
              "",
              "",
              "",
              ""
            ]);
          }
        }
      });

      const wsMapping = XLSX.utils.aoa_to_sheet([...mappingHeaders, ...mappingRows]);
      XLSX.utils.book_append_sheet(wb, wsMapping, "Dish-Ingredient Detailed Mapping");

      // Generate Download
      XLSX.writeFile(wb, "Restaurant_Cost_Calculator_ERP_Master.xlsx");
    } catch (e) {
      console.error("Failed Excel export:", e);
      alert("Failed to compile Excel file.");
    }
  };

  // Printable Summary List compilation
  const handlePrintCostSheet = () => {
    window.print();
  };

  // Find most expensive dishes to analyze efficiency
  const sortedByUnitCost = [...breakdowns].sort((a, b) => b.unitCost - a.unitCost);
  const highestPortionCost = sortedByUnitCost[0]?.unitCost || 1;

  return (
    <div className="bg-white dark:bg-gray-950 rounded-2xl border border-gray-100 dark:border-gray-900 p-6 shadow-xs flex flex-col gap-6">
      
      {/* Tab Selectors */}
      <div className="flex border-b border-gray-150 dark:border-gray-900 pb-1.5 gap-4">
        <button
          onClick={() => setActiveTab('comparison')}
          className={`pb-2.5 text-xs font-bold leading-none cursor-pointer transition-all flex items-center gap-1.5 border-b-2 ${
            activeTab === 'comparison'
              ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
              : 'border-transparent text-gray-400 hover:text-gray-600'
          }`}
        >
          <BarChart className="h-4 w-4" />
          Menu comparisons
        </button>
        <button
          onClick={() => setActiveTab('margins')}
          className={`pb-2.5 text-xs font-bold leading-none cursor-pointer transition-all flex items-center gap-1.5 border-b-2 ${
            activeTab === 'margins'
              ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
              : 'border-transparent text-gray-400 hover:text-gray-600'
          }`}
        >
          <TrendingUp className="h-4 w-4" />
          Profit Margin Optimizer
        </button>
        <button
          onClick={() => setActiveTab('export')}
          className={`pb-2.5 text-xs font-bold leading-none cursor-pointer transition-all flex items-center gap-1.5 border-b-2 ${
            activeTab === 'export'
              ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
              : 'border-transparent text-gray-400 hover:text-gray-600'
          }`}
        >
          <Download className="h-4 w-4" />
          Export Reports
        </button>
      </div>

      {/* 1. CHART COMPARISONS TAB */}
      {activeTab === 'comparison' && (
        <div className="flex flex-col gap-5 animate-fadeIn">
          
          <div className="flex flex-col">
            <span className="text-xs font-bold text-gray-800 dark:text-gray-200">Portion Yield Cost Comparisons</span>
            <span className="text-2xs text-gray-400">Side-by-side cost distribution analyze</span>
          </div>

          <div className="flex flex-col gap-4">
            {breakdowns.length === 0 ? (
              <div className="text-center py-10 border border-dashed border-gray-150 dark:border-gray-900 rounded-xl text-gray-400 dark:text-gray-600 font-mono text-2xs">
                No active dishes to display. Construct recipes first.
              </div>
            ) : (
              breakdowns.map((bd) => {
                const percentageOfMax = (bd.unitCost / highestPortionCost) * 100;
                
                return (
                  <div key={bd.id} className="flex flex-col gap-1.5 text-xs sm:text-sm">
                    <div className="flex justify-between items-center">
                      <span className="font-bold text-gray-800 dark:text-gray-250 truncate pr-2">{bd.name}</span>
                      <span className="font-mono font-bold text-gray-700 dark:text-gray-400 shrink-0">
                        ${bd.unitCost.toFixed(2)}{' '}
                        <span className="text-[10px] text-gray-300 dark:text-gray-500 lowercase font-sans font-normal">/ portion</span>
                      </span>
                    </div>
                    {/* Visual Gauge Fill Bar */}
                    <div className="w-full bg-gray-100 dark:bg-gray-900 rounded-full h-3 overflow-hidden">
                      <div 
                        className="bg-indigo-600 dark:bg-indigo-700 h-full rounded-full transition-all duration-500" 
                        style={{ width: `${Math.max(percentageOfMax, 4)}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Quick Portfolio Sum */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-2">
            <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-xl flex items-center gap-3">
              <div className="p-2 sm:p-3 bg-indigo-50 dark:bg-indigo-950/40 rounded-lg shrink-0">
                <Briefcase className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              </div>
              <div className="flex flex-col">
                <span className="text-2xs font-mono font-bold text-gray-400 uppercase">Average Dish Unit Price</span>
                <span className="text-sm sm:text-base font-extrabold text-gray-800 dark:text-gray-200">
                  ${breakdowns.length > 0 ? (breakdowns.reduce((acc, bd) => acc + bd.unitCost, 0) / breakdowns.length).toFixed(2) : '0.00'}
                </span>
              </div>
            </div>

            <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-xl flex items-center gap-3">
              <div className="p-2 sm:p-3 bg-emerald-50 dark:bg-emerald-950/40 rounded-lg shrink-0">
                <BadgeDollarSign className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="flex flex-col">
                <span className="text-2xs font-mono font-bold text-gray-400 uppercase">Most Expensive portion</span>
                <span className="text-sm sm:text-base font-extrabold text-gray-800 dark:text-gray-200">
                  {sortedByUnitCost[0] ? `${sortedByUnitCost[0].name} ($${sortedByUnitCost[0].unitCost.toFixed(2)})` : 'None'}
                </span>
              </div>
            </div>
          </div>

        </div>
      )}

      {/* 2. PROFIT MARGIN OPTIMIZER */}
      {activeTab === 'margins' && (
        <div className="flex flex-col gap-5 animate-fadeIn">
          
          {/* Multiplier Slider */}
          <div className="p-4 bg-indigo-50/20 dark:bg-indigo-950/10 border border-indigo-100 dark:border-indigo-900/30 rounded-xl flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex flex-col">
                <span className="text-xs font-bold text-indigo-950 dark:text-indigo-300">Set Target Food Cost Ratio %</span>
                <span className="text-[10px] text-gray-400 font-mono">Standard margins: 25% (very profitable) to 40% (average)</span>
              </div>
              <span className="text-sm sm:text-base font-extrabold text-indigo-600 dark:text-indigo-400 font-mono">{foodCostMultiplier}%</span>
            </div>
            
            <input
              type="range"
              min="15"
              max="50"
              value={foodCostMultiplier}
              onChange={(e) => {
                const val = parseInt(e.target.value);
                setFoodCostMultiplier(val);
                localStorage.setItem('recipeCostSelectedMargin', (100 - val).toString());
              }}
              className="w-full text-indigo-600 rounded-lg bg-gray-200 dark:bg-gray-800 accent-indigo-600 h-1.5 cursor-pointer"
            />
          </div>

          {/* Margins breakdown list to suggest selling tags */}
          <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest font-mono">Suggested Retail optimization</span>
          
          <div className="flex flex-col gap-3.5 max-h-96 overflow-y-auto">
            {breakdowns.length === 0 ? (
              <div className="text-center py-10 border border-dashed border-gray-150 dark:border-gray-900 rounded-xl text-gray-400 dark:text-gray-600 font-mono text-2xs">
                No active dishes to evaluate. Add recipes first.
              </div>
            ) : (
              breakdowns.map((bd) => {
                const suggestedPrice = getSuggestedPrice(bd.unitCost);
                const customVal = customPrices[bd.id] || '';
                const profitMargin = customVal ? getProfitMargin(bd.unitCost, customVal) : (100 - foodCostMultiplier);

                return (
                  <div 
                    key={bd.id}
                    className="p-3.5 border border-gray-150 dark:border-gray-900 bg-gray-50/20 dark:bg-gray-950/20 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
                  >
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="font-bold text-gray-850 dark:text-gray-150 truncate block">{bd.name}</span>
                      <span className="text-[10px] text-gray-400 font-mono leading-tight mt-0.5">
                        Raw Cost: ${bd.unitCost.toFixed(2)} / serving
                      </span>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      {/* Suggested */}
                      <div className="flex flex-col">
                        <span className="text-[9px] uppercase font-bold text-gray-400 dark:text-gray-500 font-mono">Target RRP</span>
                        <span className="font-extrabold text-xs sm:text-sm text-indigo-650 dark:text-indigo-400 font-mono">
                          ${suggestedPrice.toFixed(2)}
                        </span>
                      </div>

                      {/* Custom Price Setting */}
                      <div className="flex flex-col w-20">
                        <span className="text-[9px] uppercase font-bold text-gray-400 dark:text-gray-500 font-mono">Retail Price</span>
                        <div className="flex items-center border border-gray-150 dark:border-gray-800 bg-white dark:bg-gray-950 px-1 py-0.5 rounded-md mt-0.5 text-2xs">
                          <span className="text-gray-300 font-mono font-bold mr-0.5">$</span>
                          <input
                            type="number"
                            step="0.01"
                            placeholder={suggestedPrice.toFixed(2)}
                            value={customVal}
                            onChange={(e) => handlePriceChange(bd.id, e.target.value)}
                            className="w-full bg-transparent font-mono focus:outline-hidden p-0 border-none font-bold text-gray-700 dark:text-gray-350"
                          />
                        </div>
                      </div>

                      {/* Margin badge */}
                      <div className="flex flex-col text-right">
                        <span className="text-[9px] uppercase font-bold text-gray-400 dark:text-gray-500 font-mono text-right">Margin</span>
                        <span className={`text-2xs sm:text-xs font-black font-mono leading-none mt-1.5 p-1 rounded-sm ${
                          profitMargin >= 70 
                            ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600' 
                            : profitMargin >= 60 
                              ? 'bg-blue-50 dark:bg-blue-950/20 text-blue-500' 
                              : 'bg-amber-50 dark:bg-amber-950/20 text-amber-500'
                        }`}>
                          {profitMargin.toFixed(0)}% Margin
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

        </div>
      )}

      {/* 3. EXPORT MODULES */}
      {activeTab === 'export' && (
        <div className="flex flex-col gap-6 animate-fadeIn text-xs sm:text-sm">
          <div className="flex flex-col">
            <span className="font-bold text-gray-700 dark:text-gray-350">Culinary Costing Data Exporter</span>
            <span className="text-[11px] text-gray-400">Download formatted relational sheets to inspect recipes and prices on Excel or physical media.</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            
            {/* Excel card */}
            <div className="p-4 border border-gray-150 dark:border-gray-900 bg-gray-50/30 dark:bg-gray-900/10 rounded-xl flex flex-col gap-3.5">
              <div className="flex items-start gap-3">
                <div className="p-2 sm:p-3 bg-emerald-50 dark:bg-emerald-950/30 rounded-lg shrink-0">
                  <FileText className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-bold text-gray-800 dark:text-gray-250">Download Excel Workbook</span>
                  <span className="text-[11px] text-gray-400 mt-0.5">Exports three fully structured sheets: Material inventory, Active Dishes, and mapping lists.</span>
                </div>
              </div>
              <button
                onClick={handleExportToExcel}
                className="w-full flex items-center justify-center gap-1.5 py-2 bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-700 dark:hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold cursor-pointer transition-all shadow-2xs"
              >
                <Download className="h-4 w-4" />
                Export Excel Spreadsheet
              </button>
            </div>

            {/* Print card */}
            <div className="p-4 border border-gray-150 dark:border-gray-900 bg-gray-50/30 dark:bg-gray-900/10 rounded-xl flex flex-col gap-3.5">
              <div className="flex items-start gap-3">
                <div className="p-2 sm:p-3 bg-indigo-50 dark:bg-indigo-950/30 rounded-lg shrink-0">
                  <PieChart className="h-5 w-5 text-indigo-650 dark:text-indigo-400" />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-bold text-gray-800 dark:text-gray-250">Print Recipe Cost-sheets</span>
                  <span className="text-[11px] text-gray-400 mt-0.5">Triggers formatted browser print templates to print cost breakdown folders for chef logs.</span>
                </div>
              </div>
              <button
                onClick={handlePrintCostSheet}
                className="w-full flex items-center justify-center gap-1.5 py-2 bg-gray-950 hover:bg-gray-850 dark:bg-indigo-600 dark:hover:bg-indigo-755 text-white rounded-lg text-xs font-semibold cursor-pointer transition-all shadow-2xs"
              >
                <Scale className="h-4 w-4" />
                Print Breakdowns / PDF
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
}
