/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { doc, setDoc, deleteDoc, collection } from 'firebase/firestore';
import { db, handleFirestoreError, auth } from '../firebase';
import { Dish, DishIngredient, Ingredient, OperationType } from '../types';
import { checkCircularReference, DishCostBreakdown } from '../utils/calcEngine';
import { 
  Plus, 
  Trash2, 
  Pin, 
  Copy, 
  Edit, 
  AlertCircle,
  X, 
  Check,
  ChevronUp,
  ChevronDown,
  Search,
  GripVertical,
  Upload,
  AlertTriangle
} from 'lucide-react';

interface DishBuilderProps {
  dishes: Dish[];
  ingredients: Ingredient[];
  mappings: Record<string, DishIngredient[]>;
  calculatedCosts: Record<string, DishCostBreakdown>;
  onStateRefresh: (ingredients: Ingredient[], dishes: Dish[], mappings: Record<string, DishIngredient[]>) => void;
  userId: string;
}

interface ParsedIngredient {
  name: string;
  quantity: number;
  originalQuantity: number;
  unit: string;
  matchedId: string | null;
  itemType?: 'ingredient' | 'dish';
}

interface ParsedDish {
  name: string;
  ingredients: ParsedIngredient[];
  wastagePercent: number;
  prepCost: number;
  overheads: number;
  yieldQuantity: number;
  yieldUnit: string;
}

type SortOption = 'manual' | 'alpha-asc' | 'alpha-desc' | 'cost-asc' | 'cost-desc';

interface SearchableIngredientSelectProps {
  ingredients: Ingredient[];
  dishes: Dish[];
  onSelect: (id: string, type: 'ingredient' | 'dish') => void;
}

function SearchableIngredientSelect({ ingredients, dishes, onSelect }: SearchableIngredientSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [openDirection, setOpenDirection] = useState<'down' | 'up'>('down');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (isOpen && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const viewportHeight = window.innerHeight;
      const spaceBelow = viewportHeight - rect.bottom;
      const spaceAbove = rect.top;

      // Dropdown height is approx 240px. If space below is narrow and we have space above, open upwards.
      if (spaceBelow < 240 && spaceAbove > 240) {
        setOpenDirection('up');
      } else {
        setOpenDirection('down');
      }
    }
  }, [isOpen]);

  const combinedSorted = [
    ...ingredients.map(ing => ({ id: ing.id, name: ing.name, unit: ing.unit, type: 'ingredient' as 'ingredient' | 'dish' })),
    ...dishes.map(d => ({ id: d.id, name: d.name, unit: d.yieldUnit || 'portion', type: 'dish' as 'ingredient' | 'dish' }))
  ].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  const filtered = combinedSorted.filter(item => 
    item.name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="relative inline-block text-left font-sans" ref={containerRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="text-2xs px-2.5 py-1.5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 rounded-lg cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-850 flex items-center justify-between gap-1.5 font-bold transition-all max-w-[140px] truncate shadow-2xs"
      >
        <span>Map to existing...</span>
        <ChevronDown className={`h-3.5 w-3.5 text-slate-400 shrink-0 transition-transform ${isOpen && openDirection === 'up' ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div 
          className={`absolute right-0 ${
            openDirection === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
          } w-64 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl z-[9999] p-2.5 flex flex-col gap-2 animate-fadeIn`}
          style={{ transformOrigin: openDirection === 'up' ? 'bottom right' : 'top right' }}
        >
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search item or dish..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full text-xs pl-8 pr-3 py-2 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 rounded-lg focus:outline-hidden focus:border-indigo-500 font-sans font-medium"
              autoFocus
            />
          </div>
          <div className="max-h-48 overflow-y-auto flex flex-col divide-y divide-slate-100 dark:divide-slate-800/40 border border-slate-100 dark:border-slate-800/50 rounded-lg bg-white dark:bg-slate-950">
            {filtered.length === 0 ? (
              <span className="text-[10px] text-slate-400 p-3 text-center italic">No items found</span>
            ) : (
              filtered.map(item => (
                <button
                  key={`${item.type}-${item.id}`}
                  type="button"
                  onClick={() => {
                    onSelect(item.id, item.type);
                    setIsOpen(false);
                    setSearch('');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-900/60 text-slate-800 dark:text-slate-100 cursor-pointer transition-all flex items-center justify-between gap-2 border-none"
                >
                  <div className="flex flex-col min-w-0">
                    <span className="font-semibold truncate text-[11px] text-slate-800 dark:text-slate-200">
                      {item.name}
                    </span>
                    <span className="text-[9px] text-slate-400 dark:text-slate-500 font-medium leading-none mt-0.5">
                      {item.type === 'dish' ? 'Sub-Dish' : 'Raw Ingredient'}
                    </span>
                  </div>
                  <span className="shrink-0 text-[9px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-mono font-bold uppercase tracking-wider">
                    {item.unit}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function DishBuilder({
  dishes,
  ingredients,
  mappings,
  calculatedCosts,
  onStateRefresh,
  userId
}: DishBuilderProps) {
  const [activeDishId, setActiveDishId] = useState<string | null>(() => {
    return dishes.length > 0 ? dishes[0].id : null;
  });
  const [confirmConfig, setConfirmConfig] = useState<{
    title: string;
    message: string;
    onConfirm: () => void;
    confirmText?: string;
    iconType?: 'delete' | 'clone';
  } | null>(null);
  const [sortOption, setSortOption] = useState<SortOption>(() => {
    return (localStorage.getItem('dish_sort_option') as SortOption) || 'alpha-asc';
  });

  const updateSortOption = (opt: SortOption) => {
    setSortOption(opt);
    localStorage.setItem('dish_sort_option', opt);
  };
  const [searchTerm, setSearchTerm] = useState('');
  
  // Dish Edit States
  const [isDishFormOpen, setIsDishFormOpen] = useState(false);
  const [editingDish, setEditingDish] = useState<Dish | null>(null);
  const [dishFormData, setDishFormData] = useState({
    name: '',
    description: '',
    wastagePercent: '5',
    prepCost: '0',
    overheads: '0',
    yieldQuantity: '1',
    yieldUnit: 'serving',
    isBulk: false,
    servingsCount: '1',
  });
  const [dishError, setDishError] = useState<string | null>(null);

  // Profit Calculator slider setting
  const [targetMargin, setTargetMargin] = useState(() => {
    const saved = localStorage.getItem('recipeCostSelectedMargin');
    return saved ? parseInt(saved, 10) : 30;
  });

  // Ingredient Add Multi-Select Modal States
  const [isAddIngredientOpen, setIsAddIngredientOpen] = useState(false);
  const [multiSelectSearch, setMultiSelectSearch] = useState('');
  const [selectedItemsMap, setSelectedItemsMap] = useState<Record<string, {
    quantity: number;
    unit: string;
    itemType: 'ingredient' | 'dish';
  }>>({});
  const [modalError, setModalError] = useState<string | null>(null);

  // Bulk dish upload states
  const [isBulkUploadOpen, setIsBulkUploadOpen] = useState(false);
  const [rawBulkInput, setRawBulkInput] = useState('');
  const [bulkParsedDishes, setBulkParsedDishes] = useState<ParsedDish[]>([]);
  const [isBulkReviewActive, setIsBulkReviewActive] = useState(false);
  const [isBulkUploading, setIsBulkUploading] = useState(false);
  const [bulkErrorMsg, setBulkErrorMsg] = useState<string | null>(null);

  // Missing ingredient popup state
  const [missingIngPopup, setMissingIngPopup] = useState<{
    unrecognizedName: string;
    dishIndex: number;
    ingIndex: number;
  } | null>(null);
  const [newIngPriceStr, setNewIngPriceStr] = useState('150');
  const [newIngUnit, setNewIngUnit] = useState('kg');

  // Mapping to existing dropdown selection
  const [selectedExistingIngId, setSelectedExistingIngId] = useState('');

  // Active Selected Dish Obj & Breakdown calculation
  // Fallback to first dish if active selection was deleted
  const resolvedActiveDishId = (activeDishId && dishes.some(d => d.id === activeDishId))
    ? activeDishId 
    : (dishes.length > 0 ? dishes[0].id : null);

  const activeDishObj = dishes.find(d => d.id === resolvedActiveDishId);
  const activeDishBreakdown = resolvedActiveDishId ? calculatedCosts[resolvedActiveDishId] : null;

  // Local transient state for editing active dish properties without instantly writing to Firestore on keystroke
  const [localFields, setLocalFields] = useState({
    name: '',
    description: '',
    wastagePercent: '',
    prepCost: '',
    overheads: '',
    yieldQuantity: '',
    isBulk: false,
    servingsCount: '1',
    yieldUnit: 'serving',
  });

  // Track the ID of the dish being edited locally to prevent stale overrides
  const [localDishId, setLocalDishId] = useState<string | null>(null);

  // Local quantities for each recipe line item to prevent instant db updates on keystroke
  const [localQuantities, setLocalQuantities] = useState<Record<string, string>>({});

  // Sync state if active selection shifts
  React.useEffect(() => {
    if (!resolvedActiveDishId && dishes.length > 0) {
      setActiveDishId(dishes[0].id);
    }
  }, [dishes, resolvedActiveDishId]);

  // Sync localFields on activeDishObj change
  React.useEffect(() => {
    if (activeDishObj) {
      setLocalFields({
        name: activeDishObj.name || '',
        description: activeDishObj.description || '',
        wastagePercent: (activeDishObj.wastagePercent ?? 0).toString(),
        prepCost: (activeDishObj.prepCost ?? 0).toString(),
        overheads: (activeDishObj.overheads ?? 0).toString(),
        yieldQuantity: (activeDishObj.yieldQuantity ?? 1).toString(),
        isBulk: !!activeDishObj.isBulk,
        servingsCount: (activeDishObj.servingsCount ?? 1).toString(),
        yieldUnit: activeDishObj.yieldUnit || 'serving',
      });
      setLocalDishId(activeDishObj.id);
    } else {
      setLocalFields({
        name: '',
        description: '',
        wastagePercent: '',
        prepCost: '',
        overheads: '',
        yieldQuantity: '',
        isBulk: false,
        servingsCount: '1',
        yieldUnit: 'serving',
      });
      setLocalDishId(null);
    }
  }, [resolvedActiveDishId]);

  // Synchronize from activeDishObj when it is updated externally but is still the same dish we are editing
  React.useEffect(() => {
    if (activeDishObj && activeDishObj.id === localDishId) {
      // Do not overwrite fields if the active element is currently focused to avoid messing up active cursor/input selection position
      const focusedEl = document.activeElement;
      const isEditingField = focusedEl && focusedEl.tagName === 'INPUT' && focusedEl.closest('.lg\\:col-span-6'); 
      
      if (!isEditingField) {
        setLocalFields(prev => {
          const name = activeDishObj.name || '';
          const description = activeDishObj.description || '';
          const wastagePercent = (activeDishObj.wastagePercent ?? 0).toString();
          const prepCost = (activeDishObj.prepCost ?? 0).toString();
          const overheads = (activeDishObj.overheads ?? 0).toString();
          const yieldQuantity = (activeDishObj.yieldQuantity ?? 1).toString();
          const isBulk = !!activeDishObj.isBulk;
          const servingsCount = (activeDishObj.servingsCount ?? 1).toString();
          const yieldUnit = activeDishObj.yieldUnit || 'serving';

          if (
            prev.name !== name ||
            prev.description !== description ||
            prev.wastagePercent !== wastagePercent ||
            prev.prepCost !== prepCost ||
            prev.overheads !== overheads ||
            prev.yieldQuantity !== yieldQuantity ||
            prev.isBulk !== isBulk ||
            prev.servingsCount !== servingsCount ||
            prev.yieldUnit !== yieldUnit
          ) {
            return { name, description, wastagePercent, prepCost, overheads, yieldQuantity, isBulk, servingsCount, yieldUnit };
          }
          return prev;
        });
      }
    }
  }, [activeDishObj, localDishId]);

  // Keep localQuantities sync'd with the backing data when it changes externally
  React.useEffect(() => {
    if (activeDishBreakdown) {
      const activeElement = document.activeElement;
      const activeMappingId = activeElement?.getAttribute('data-mapping-id');

      setLocalQuantities(prev => {
        const nextQ = { ...prev };
        let changed = false;

        activeDishBreakdown.ingredientDetails.forEach((det) => {
          if (det.mappingId !== activeMappingId) {
            const nextValStr = det.requestedQuantity.toString();
            if (nextQ[det.mappingId] !== nextValStr) {
              nextQ[det.mappingId] = nextValStr;
              changed = true;
            }
          }
        });

        return changed ? nextQ : prev;
      });
    } else {
      setLocalQuantities({});
    }
  }, [activeDishBreakdown]);

  // Sorting Dishes: Pinned vs Unpinned
  const pinnedDishes = dishes.filter(d => d.pinned);
  let unpinnedDishes = dishes.filter(d => !d.pinned);

  if (sortOption === 'alpha-asc') {
    unpinnedDishes.sort((a, b) => a.name.localeCompare(b.name));
  } else if (sortOption === 'alpha-desc') {
    unpinnedDishes.sort((a, b) => b.name.localeCompare(a.name));
  } else if (sortOption === 'cost-asc') {
    unpinnedDishes.sort((a, b) => {
      const costA = calculatedCosts[a.id]?.totalCost || 0;
      const costB = calculatedCosts[b.id]?.totalCost || 0;
      return costA - costB;
    });
  } else if (sortOption === 'cost-desc') {
    unpinnedDishes.sort((a, b) => {
      const costA = calculatedCosts[a.id]?.totalCost || 0;
      const costB = calculatedCosts[b.id]?.totalCost || 0;
      return costB - costA;
    });
  } else {
    // manual 'order' sorting
    unpinnedDishes.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }

  const sortedDishes = [...pinnedDishes, ...unpinnedDishes].filter(d =>
    d.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Action methods: Edit/Create Dish doc
  const handleEditDishClick = (dish: Dish) => {
    setEditingDish(dish);
    setDishFormData({
      name: dish.name,
      description: dish.description || '',
      wastagePercent: (dish.wastagePercent ?? 0).toString(),
      prepCost: (dish.prepCost ?? 0).toString(),
      overheads: (dish.overheads ?? 0).toString(),
      yieldQuantity: (dish.yieldQuantity ?? 1).toString(),
      yieldUnit: dish.yieldUnit || 'serving',
      isBulk: !!dish.isBulk,
      servingsCount: (dish.servingsCount ?? 1).toString(),
    });
    setDishError(null);
    setIsDishFormOpen(true);
  };

  const handleNewDishClick = async () => {
    const newId = `dish_${Date.now()}`;
    const nextOrder = (dishes.length > 0 ? Math.max(...dishes.map(d => d.order ?? 0)) + 1 : 0);
    const resolvedOwnerId = auth.currentUser?.uid || userId || "";
    
    const newDish: Dish = {
      id: newId,
      name: 'New Dish',
      description: '',
      wastagePercent: 5,
      prepCost: 20,
      overheads: 10,
      yieldQuantity: 1,
      yieldUnit: 'serving',
      isBulk: false,
      servingsCount: 1,
      pinned: false,
      order: nextOrder,
      ownerId: resolvedOwnerId,
      updatedAt: new Date().toISOString()
    };
    
    try {
      await setDoc(doc(db, 'dishes', newId), newDish);
      const updatedDishes = [...dishes, newDish];
      onStateRefresh(ingredients, updatedDishes, mappings);
      setActiveDishId(newId);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `dishes/${newId}`);
    }
  };

  // Direct persistence updates on changing active row fields
  const handleDirectFieldUpdate = async (field: keyof Dish, value: any) => {
    if (!activeDishObj) return;
    
    let finalVal = value;
    if (['wastagePercent', 'prepCost', 'overheads', 'yieldQuantity', 'servingsCount'].includes(field)) {
      const parsedNum = parseFloat(value);
      finalVal = isNaN(parsedNum) ? 0 : parsedNum;
    }

    if (field === 'name') {
      const trimmed = value.trim();
      const hasDuplicate = dishes.some(d =>
        d.id !== activeDishObj.id && d.name.toLowerCase().trim() === trimmed.toLowerCase()
      );
      if (hasDuplicate) {
        alert("A recipe with this title already exists.");
        setLocalFields(prev => ({ ...prev, name: activeDishObj.name }));
        return;
      }
    }

    const updatedDish: Dish = {
      ...activeDishObj,
      [field]: finalVal,
      updatedAt: new Date().toISOString()
    };

    onStateRefresh(
      ingredients,
      dishes.map(d => d.id === activeDishObj.id ? updatedDish : d),
      mappings
    );

    try {
      await setDoc(doc(db, 'dishes', activeDishObj.id), updatedDish);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `dishes/${activeDishObj.id}`);
    }
  };

  const handleSaveDish = async (e: React.FormEvent) => {
    e.preventDefault();
    setDishError(null);

    const wastageNum = parseFloat(dishFormData.wastagePercent);
    const prepNum = parseFloat(dishFormData.prepCost);
    const overheadsNum = parseFloat(dishFormData.overheads);
    const yieldQuantityNum = parseFloat(dishFormData.yieldQuantity);

    if (!dishFormData.name.trim()) {
      setDishError("Recipe title is required.");
      return;
    }
    if (isNaN(wastageNum) || wastageNum < 0 || wastageNum > 100) {
      setDishError("Wastage must be a valid percentage between 0 and 100.");
      return;
    }
    if (isNaN(prepNum) || prepNum < 0) {
      setDishError("Preparation cost must be positive.");
      return;
    }
    if (isNaN(overheadsNum) || overheadsNum < 0) {
      setDishError("Overheads cost must be positive.");
      return;
    }
    if (isNaN(yieldQuantityNum) || yieldQuantityNum <= 0) {
      setDishError("Yield quantity must be a positive integer/decimal.");
      return;
    }

    const targetId = editingDish?.id || `dish_${Date.now()}`;

    const hasDuplicate = dishes.some(d =>
      d.id !== targetId && d.name.toLowerCase().trim() === dishFormData.name.toLowerCase().trim()
    );
    if (hasDuplicate) {
      setDishError("A recipe with this title already exists.");
      return;
    }

    const nextOrder = editingDish?.order ?? (dishes.length > 0 ? Math.max(...dishes.map(d => d.order ?? 0)) + 1 : 0);

    const servingsCountNum = parseFloat(dishFormData.servingsCount);
    if (dishFormData.isBulk && (isNaN(servingsCountNum) || servingsCountNum <= 0)) {
      setDishError("A bulk dish must specify a positive servings size count.");
      return;
    }

    const newDish: Dish = {
      id: targetId,
      name: dishFormData.name.trim(),
      description: dishFormData.description.trim() || "",
      wastagePercent: wastageNum,
      prepCost: prepNum,
      overheads: overheadsNum,
      yieldQuantity: yieldQuantityNum,
      yieldUnit: dishFormData.yieldUnit.trim() || 'serving',
      isBulk: !!dishFormData.isBulk,
      servingsCount: dishFormData.isBulk ? (servingsCountNum || 1) : 1,
      pinned: editingDish?.pinned ?? false,
      order: nextOrder,
      ownerId: userId,
      updatedAt: new Date().toISOString()
    };

    try {
      await setDoc(doc(db, 'dishes', targetId), newDish);
      
      let updatedDishes = [];
      if (editingDish) {
        updatedDishes = dishes.map(d => d.id === targetId ? newDish : d);
      } else {
        updatedDishes = [...dishes, newDish];
        setActiveDishId(targetId);
      }

      onStateRefresh(ingredients, updatedDishes, mappings);
      setIsDishFormOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `dishes/${targetId}`);
    }
  };

  const handleDeleteDish = (dishId: string) => {
    setConfirmConfig({
      title: "Permanently delete this dish recipe?",
      message: "Any subcollection ingredient mappings will be removed. This action is irreversible.",
      iconType: "delete",
      confirmText: "Delete Recipe",
      onConfirm: async () => {
        const mappingList = mappings[dishId] || [];
        try {
          await Promise.all(
            mappingList.map(item => deleteDoc(doc(db, 'dishes', dishId, 'ingredients', item.id)))
          );
          await deleteDoc(doc(db, 'dishes', dishId));
          
          if (resolvedActiveDishId === dishId) {
            setActiveDishId(null);
          }
          
          onStateRefresh(
            ingredients,
            dishes.filter(d => d.id !== dishId),
            Object.fromEntries(Object.entries(mappings).filter(([k]) => k !== dishId))
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `dishes/${dishId}`);
        }
      }
    });
  };

  const handleCopyDish = (dish: Dish) => {
    setConfirmConfig({
      title: `Clone "${dish.name}"?`,
      message: "This clones all item quantities and subcategory properties into a new template.",
      iconType: "clone",
      confirmText: "Clone Template",
      onConfirm: async () => {
        const newId = `dish_copy_${Date.now()}`;
        const nextOrder = (dishes.length > 0 ? Math.max(...dishes.map(d => d.order ?? 0)) + 1 : 0);

        const clonedDish: Dish = {
          ...dish,
          id: newId,
          name: `${dish.name} (copy)`,
          pinned: false,
          order: nextOrder,
          updatedAt: new Date().toISOString()
        };

        const originalIngs = mappings[dish.id] || [];

        try {
          await setDoc(doc(db, 'dishes', newId), clonedDish);

          const newMappingsList: DishIngredient[] = [];
          await Promise.all(
            originalIngs.map(async (orig, idx) => {
              const mappingId = `mcl_${Date.now()}_${idx}`;
              const newMapping: DishIngredient = {
                id: mappingId,
                dishId: newId,
                itemType: orig.itemType,
                itemId: orig.itemId,
                quantity: orig.quantity,
                unit: orig.unit,
                order: orig.order
              };
              await setDoc(doc(db, 'dishes', newId, 'ingredients', mappingId), newMapping);
              newMappingsList.push(newMapping);
            })
          );

          const updatedDishes = [...dishes, clonedDish];
          const updatedMappings = { ...mappings, [newId]: newMappingsList };
          onStateRefresh(ingredients, updatedDishes, updatedMappings);
          setActiveDishId(newId);
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `dishes/${newId}`);
        }
      }
    });
  };

  const togglePinDish = async (dish: Dish) => {
    const updated: Dish = {
      ...dish,
      pinned: !dish.pinned,
      updatedAt: new Date().toISOString()
    };

    try {
      await setDoc(doc(db, 'dishes', dish.id), updated);
      onStateRefresh(
        ingredients,
        dishes.map(d => d.id === dish.id ? updated : d),
        mappings
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `dishes/${dish.id}`);
    }
  };

  // Move unpinned recipe manually Up or Down
  const moveUnpinnedDish = async (indexInUnpinned: number, direction: 'up' | 'down') => {
    if (sortOption !== 'manual') return;

    if (direction === 'up' && indexInUnpinned === 0) return;
    if (direction === 'down' && indexInUnpinned === unpinnedDishes.length - 1) return;

    const swapIndex = direction === 'up' ? indexInUnpinned - 1 : indexInUnpinned + 1;
    
    const currentItem = unpinnedDishes[indexInUnpinned];
    const swapItem = unpinnedDishes[swapIndex];

    const currentOrder = currentItem.order ?? 0;
    const swapOrder = swapItem.order ?? 0;

    const updatedCurrent = { ...currentItem, order: swapOrder, updatedAt: new Date().toISOString() };
    const updatedSwap = { ...swapItem, order: currentOrder, updatedAt: new Date().toISOString() };

    try {
      await Promise.all([
        setDoc(doc(db, 'dishes', currentItem.id), updatedCurrent),
        setDoc(doc(db, 'dishes', swapItem.id), updatedSwap)
      ]);

      const newList = dishes.map(d => {
        if (d.id === currentItem.id) return updatedCurrent;
        if (d.id === swapItem.id) return updatedSwap;
        return d;
      });
      onStateRefresh(ingredients, newList, mappings);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `dishes/${currentItem.id}`);
    }
  };

  // Direct edit mapping quantities on Composer cards
  const handleInlineMappingChange = async (mappingId: string, valueStr: string, unitStr: string) => {
    if (!resolvedActiveDishId) return;
    const activeList = mappings[resolvedActiveDishId] || [];
    const targetMap = activeList.find(m => m.id === mappingId);
    if (!targetMap) return;

    const parsedQty = parseFloat(valueStr);
    const resolvedQty = isNaN(parsedQty) ? 0 : parsedQty;

    const updatedMap: DishIngredient = {
      ...targetMap,
      quantity: resolvedQty,
      unit: unitStr
    };

    const nextMappingsMap = {
      ...mappings,
      [resolvedActiveDishId]: activeList.map(m => m.id === mappingId ? updatedMap : m)
    };

    onStateRefresh(ingredients, dishes, nextMappingsMap);

    try {
      await setDoc(doc(db, 'dishes', resolvedActiveDishId, 'ingredients', mappingId), updatedMap);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `dishes/${resolvedActiveDishId}/ingredients/${mappingId}`);
    }
  };

  const handleDeleteSubMapping = async (mappingId: string) => {
    if (!resolvedActiveDishId) return;
    try {
      await deleteDoc(doc(db, 'dishes', resolvedActiveDishId, 'ingredients', mappingId));
      
      const updatedMappings = {
        ...mappings,
        [resolvedActiveDishId]: (mappings[resolvedActiveDishId] || []).filter(item => item.id !== mappingId)
      };
      onStateRefresh(ingredients, dishes, updatedMappings);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `dishes/${resolvedActiveDishId}/ingredients/${mappingId}`);
    }
  };

  // 1. Bulk Parser
  const parseBulkInput = (inputText: string) => {
    try {
      setBulkErrorMsg(null);
      const lines = inputText.split('\n');
      const dishMapLocal: Record<string, ParsedDish> = {};

      let hasData = false;

      for (let i = 0; i < lines.length; i++) {
        const rawLine = lines[i].trim();
        if (!rawLine) continue;

        // Skip headers
        const isHeader = rawLine.toLowerCase().startsWith('dish') || rawLine.toLowerCase().startsWith('recipe name') || rawLine.toLowerCase().startsWith('name');
        if (isHeader) continue;

        const parts = rawLine.split(',').map(s => s.trim());
        if (parts.length < 3) continue; // Must have Dish Name, Ingredient Name, Quantity

        hasData = true;

        const dishName = parts[0];
        const ingName = parts[1];
        const qty = parseFloat(parts[2]);
        const unit = parts[3] || 'kg';

        if (!dishName || !ingName) continue;

        if (!dishMapLocal[dishName]) {
          dishMapLocal[dishName] = {
            name: dishName,
            ingredients: [],
            wastagePercent: 5,
            prepCost: 0,
            overheads: 0,
            yieldQuantity: 1,
            yieldUnit: 'serving'
          };
        }

        // Check if ingredient exists in DB, or if it matches an existing dish
        const match = ingredients.find(dbIng => dbIng.name.toLowerCase().trim() === ingName.toLowerCase());
        const matchDish = dishes.find(dbDish => dbDish.name.toLowerCase().trim() === ingName.toLowerCase());
        
        const matchedId = match ? match.id : (matchDish ? matchDish.id : null);
        const itemType: 'ingredient' | 'dish' = match ? 'ingredient' : (matchDish ? 'dish' : 'ingredient');
        const resolvedUnit = unit || (match ? match.unit : (matchDish ? (matchDish.yieldUnit || 'portion') : 'kg'));

        // "If ingredient is not found in the database highlight that ingredient with 0 quantity"
        dishMapLocal[dishName].ingredients.push({
          name: match ? match.name : (matchDish ? matchDish.name : ingName),
          quantity: matchedId ? (isNaN(qty) ? 0 : qty) : 0, 
          originalQuantity: isNaN(qty) ? 0 : qty,
          unit: resolvedUnit,
          matchedId: matchedId,
          itemType: itemType
        });
      }

      if (!hasData) {
        setBulkErrorMsg("No valid entries found. Please follow the format: Dish Name, Ingredient Name, Quantity, Unit");
        return;
      }

      setBulkParsedDishes(Object.values(dishMapLocal));
      setIsBulkReviewActive(true);
    } catch (e: any) {
      setBulkErrorMsg(e.message || "Failed to parse input");
    }
  };

  // 2. Action to quick add missing ingredient to database
  const handleAddNewIngredientToDbInBulk = async () => {
    if (!missingIngPopup) return;
    const { unrecognizedName } = missingIngPopup;
    const priceNum = parseFloat(newIngPriceStr);
    if (isNaN(priceNum) || priceNum < 0) {
      alert("Please enter a valid price");
      return;
    }

    try {
      const targetId = `ing_${Date.now()}`;
      const nextOrder = (ingredients.length > 0 ? Math.max(...ingredients.map(i => i.order ?? 0)) + 1 : 0);
      const resolvedOwnerId = auth.currentUser?.uid || userId || "";

      const newIng: Ingredient = {
        id: targetId,
        name: unrecognizedName.trim(),
        unit: newIngUnit,
        pricePerUnit: priceNum,
        pinned: false,
        order: nextOrder,
        ownerId: resolvedOwnerId,
        updatedAt: new Date().toISOString()
      };

      await setDoc(doc(db, 'ingredients', targetId), newIng);

      // Refresh parent app state with new ingred
      const updatedIngredients = [...ingredients, newIng];
      onStateRefresh(updatedIngredients, dishes, mappings);

      // Update bulk parsed dishes locally to reference the newly added ingredient and restore original quantity
      const updatedDishes = bulkParsedDishes.map(dish => {
        return {
          ...dish,
          ingredients: dish.ingredients.map(ing => {
            if (ing.name.toLowerCase().trim() === unrecognizedName.toLowerCase().trim()) {
              return {
                ...ing,
                matchedId: targetId,
                itemType: 'ingredient',
                quantity: ing.originalQuantity // Restore!
              };
            }
            return ing;
          })
        };
      });

      setBulkParsedDishes(updatedDishes);
      setMissingIngPopup(null);
    } catch (err: any) {
      alert("Failed to add ingredient: " + err.message);
    }
  };

  // 3. Action to map missing ingredient to an existing database ingredient or dish
  const handleMapToExistingInBulk = (unrecognizedName: string, selectedId: string, itemType: 'ingredient' | 'dish') => {
    if (!selectedId) return;
    const name = itemType === 'ingredient' 
      ? (ingredients.find(i => i.id === selectedId)?.name || '')
      : (dishes.find(d => d.id === selectedId)?.name || '');
    
    if (!name) return;

    const updatedDishes = bulkParsedDishes.map(dish => {
      return {
        ...dish,
        ingredients: dish.ingredients.map(ing => {
          if (ing.name.toLowerCase().trim() === unrecognizedName.toLowerCase().trim()) {
            return {
              ...ing,
              matchedId: selectedId,
              name: name,
              itemType: itemType,
              quantity: ing.originalQuantity // Restore!
            };
          }
          return ing;
        })
      };
    });

    setBulkParsedDishes(updatedDishes);
    setSelectedExistingIngId('');
  };

  // 4. Action to remove an ingredient row from parsed dishes list
  const handleRemoveIngFromBulkParsed = (unrecognizedName: string) => {
    const updatedDishes = bulkParsedDishes.map(dish => {
      return {
        ...dish,
        ingredients: dish.ingredients.filter(ing => ing.name.toLowerCase().trim() !== unrecognizedName.toLowerCase().trim())
      };
    });
    setBulkParsedDishes(updatedDishes);
  };

  // 5. Save all correct dishes and their mappings
  const handleSaveBulkDishes = async () => {
    setIsBulkUploading(true);
    setBulkErrorMsg(null);
    try {
      const nextBaseOrder = (dishes.length > 0 ? Math.max(...dishes.map(d => d.order ?? 0)) + 1 : 0);
      const resolvedOwnerId = auth.currentUser?.uid || userId || "";

      const updatedDishes: Dish[] = [...dishes];
      const updatedMappings = { ...mappings };

      for (let dIdx = 0; dIdx < bulkParsedDishes.length; dIdx++) {
        const parsed = bulkParsedDishes[dIdx];
        
        // Find if dish already exists case-insensitively
        const existingDishIdx = updatedDishes.findIndex(
          d => d.name.toLowerCase().trim() === parsed.name.toLowerCase().trim()
        );

        let targetDishId = '';

        if (existingDishIdx !== -1) {
          const existingDish = updatedDishes[existingDishIdx];
          targetDishId = existingDish.id;

          // Update existing dish metadata with updatedAt
          const updatedDishDoc: Dish = {
            ...existingDish,
            updatedAt: new Date().toISOString()
          };
          
          await setDoc(doc(db, 'dishes', targetDishId), updatedDishDoc);
          updatedDishes[existingDishIdx] = updatedDishDoc;

          // Delete all old ingredients mappings for this dish from firestore
          const oldMappings = mappings[targetDishId] || [];
          for (const oldMap of oldMappings) {
            try {
              await deleteDoc(doc(db, 'dishes', targetDishId, 'ingredients', oldMap.id));
            } catch (err) {
              console.error(`Error deleting old mapping ${oldMap.id}:`, err);
            }
          }
        } else {
          targetDishId = `dish_bulk_${Date.now()}_${dIdx}`;
          
          const newDishDoc: Dish = {
            id: targetDishId,
            name: parsed.name,
            description: 'Imported via Bulk Upload',
            wastagePercent: parsed.wastagePercent,
            prepCost: parsed.prepCost,
            overheads: parsed.overheads,
            yieldQuantity: parsed.yieldQuantity,
            yieldUnit: parsed.yieldUnit,
            pinned: false,
            order: nextBaseOrder + dIdx,
            ownerId: resolvedOwnerId,
            updatedAt: new Date().toISOString()
          };

          // Write Dish to Database
          await setDoc(doc(db, 'dishes', targetDishId), newDishDoc);
          updatedDishes.push(newDishDoc);
        }

        // Write Ingredients mappings
        const mappingDocs: DishIngredient[] = [];
        for (let iIdx = 0; iIdx < parsed.ingredients.length; iIdx++) {
          const ing = parsed.ingredients[iIdx];
          const mappingId = `map_bulk_${Date.now()}_${dIdx}_${iIdx}`;
          
          const mappingDoc: DishIngredient = {
            id: mappingId,
            dishId: targetDishId,
            itemType: ing.itemType || 'ingredient',
            itemId: ing.matchedId!, // Safe since button disabled if any is null
            quantity: ing.quantity,
            unit: ing.unit,
            order: iIdx
          };

          await setDoc(doc(db, 'dishes', targetDishId, 'ingredients', mappingId), mappingDoc);
          mappingDocs.push(mappingDoc);
        }

        updatedMappings[targetDishId] = mappingDocs;
      }

      // Refresh global state
      onStateRefresh(ingredients, updatedDishes, updatedMappings);

      // Reset modal state
      setIsBulkUploadOpen(false);
      setRawBulkInput('');
      setBulkParsedDishes([]);
      setIsBulkReviewActive(false);
    } catch (err: any) {
      console.error("Bulk upload save error:", err);
      setBulkErrorMsg(err.message || "Failed to commit dishes to database");
    } finally {
      setIsBulkUploading(false);
    }
  };

  // MULTI-SELECT INGEDIENTS & SUB-DISHES COMPOSER
  const handleOpenAddIngredientsModal = () => {
    if (!resolvedActiveDishId) return;
    setSelectedItemsMap({});
    setModalError(null);
    setMultiSelectSearch('');
    setIsAddIngredientOpen(true);
  };

  const handleToggleSelectItem = (id: string, type: 'ingredient' | 'dish', defaultUnit: string) => {
    setSelectedItemsMap(prev => {
      const existing = prev[id];
      if (existing) {
        const next = { ...prev };
        delete next[id];
        return next;
      } else {
        return {
          ...prev,
          [id]: {
            quantity: type === 'ingredient' ? 0.25 : 1, // standard default
            unit: defaultUnit,
            itemType: type
          }
        };
      }
    });
  };

  const handleUpdateModalItemQty = (id: string, qtyStr: string) => {
    const num = parseFloat(qtyStr);
    setSelectedItemsMap(prev => {
      if (!prev[id]) return prev;
      return {
        ...prev,
        [id]: {
          ...prev[id],
          quantity: isNaN(num) ? 0 : num
        }
      };
    });
  };

  const handleUpdateModalItemUnit = (id: string, newUnit: string) => {
    setSelectedItemsMap(prev => {
      if (!prev[id]) return prev;
      return {
        ...prev,
        [id]: {
          ...prev[id],
          unit: newUnit
        }
      };
    });
  };

  const handleSaveMultiSelect = async () => {
    if (!resolvedActiveDishId) return;
    setModalError(null);

    const selectionArray = Object.entries(selectedItemsMap) as [string, {
      quantity: number;
      unit: string;
      itemType: 'ingredient' | 'dish';
    }][];
    
    if (selectionArray.length === 0) {
      setModalError("No items selected. Check ingredients to add.");
      return;
    }

    for (const [itemId, config] of selectionArray) {
      if (config.quantity <= 0) {
        setModalError(`Provide a positive quantity value for elements.`);
        return;
      }
      if (config.itemType === 'dish') {
        const isCircular = checkCircularReference(resolvedActiveDishId, itemId, mappings);
        if (isCircular) {
          const brokenRefName = dishes.find(d => d.id === itemId)?.name || 'Dish';
          setModalError(`Circular reference: Adding "${brokenRefName}" inside "${activeDishObj?.name}" creates circular mapping loops.`);
          return;
        }
      }
    }

    try {
      const incomingMappings: DishIngredient[] = [];
      const currentLength = mappings[resolvedActiveDishId]?.length ?? 0;
      
      await Promise.all(
        selectionArray.map(async ([itemId, config], idx) => {
          const mappingId = `map_${Date.now()}_${idx}`;
          const mappingDoc: DishIngredient = {
            id: mappingId,
            dishId: resolvedActiveDishId,
            itemType: config.itemType,
            itemId,
            quantity: config.quantity,
            unit: config.unit,
            order: currentLength + idx
          };

          await setDoc(doc(db, 'dishes', resolvedActiveDishId, 'ingredients', mappingId), mappingDoc);
          incomingMappings.push(mappingDoc);
        })
      );

      const updatedMappings = {
        ...mappings,
        [resolvedActiveDishId]: [...(mappings[resolvedActiveDishId] || []), ...incomingMappings]
      };

      onStateRefresh(ingredients, dishes, updatedMappings);
      setIsAddIngredientOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `dishes/${resolvedActiveDishId}/ingredients/multi`);
    }
  };

  const availableDishedToInclude = dishes.filter(d => d.id !== resolvedActiveDishId);

  const displayAddableIngredients = ingredients.filter(i =>
    i.name.toLowerCase().includes(multiSelectSearch.toLowerCase())
  );
  
  const displayAddableDishes = availableDishedToInclude.filter(d =>
    d.name.toLowerCase().includes(multiSelectSearch.toLowerCase())
  );

  // Profit Calculator metrics
  const totalRecipeCost = activeDishBreakdown ? activeDishBreakdown.totalCost : 0;
  const sellingPrice = totalRecipeCost / (1 - targetMargin / 100);
  const calculatedProfit = sellingPrice - totalRecipeCost;

  const renderDishCard = (dish: Dish) => {
    const breakdown = calculatedCosts[dish.id];
    const isSelected = resolvedActiveDishId === dish.id;
    const subItemsCount = mappings[dish.id]?.length ?? 0;

    const unpinnedIdx = unpinnedDishes.findIndex(ud => ud.id === dish.id);
    const isUnpinned = unpinnedIdx !== -1;

    return (
      <div
        key={dish.id}
        onClick={() => setActiveDishId(dish.id)}
        className={`group relative p-3 border rounded-xl transition-all cursor-pointer select-none flex items-center justify-between gap-2.5 ${
          isSelected 
            ? 'border-indigo-600 bg-indigo-50/10 dark:bg-indigo-950/20 shadow-xs scale-[1.01]' 
            : dish.pinned
              ? 'border-amber-200 dark:border-amber-950/20 bg-amber-50/5 dark:bg-amber-950/5'
              : 'border-slate-150 dark:border-slate-850 bg-slate-50/40 dark:bg-slate-950/10'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {/* Move gripper handles with buttons if manual sorting selected */}
          {isUnpinned && sortOption === 'manual' ? (
            <div className="flex flex-col gap-0.5" onClick={e => e.stopPropagation()}>
              <button 
                onClick={() => moveUnpinnedDish(unpinnedIdx, 'up')}
                disabled={unpinnedIdx === 0}
                className="text-slate-350 hover:text-slate-600 disabled:opacity-30 disabled:pointer-events-none"
              >
                <ChevronUp className="h-2.5 w-2.5" />
              </button>
              <GripVertical className="h-3.5 w-3.5 text-slate-300 dark:text-slate-700 shrink-0 select-none cursor-grab" />
              <button 
                onClick={() => moveUnpinnedDish(unpinnedIdx, 'down')}
                disabled={unpinnedIdx === unpinnedDishes.length - 1}
                className="text-slate-350 hover:text-slate-600 disabled:opacity-30 disabled:pointer-events-none"
              >
                <ChevronDown className="h-2.5 w-2.5" />
              </button>
            </div>
          ) : (
            <GripVertical className="h-3.5 w-3.5 text-slate-200 dark:text-slate-800 shrink-0 select-none" />
          )}

          <div className="flex flex-col min-w-0 pr-1">
            <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-150 break-words leading-tight group-hover:text-indigo-650 dark:group-hover:text-indigo-400">
              {dish.name}
            </span>
            <span className="text-[10px] text-slate-400 font-medium font-sans mt-0.5">
              {subItemsCount} {subItemsCount === 1 ? 'item' : 'items'}
            </span>
          </div>
        </div>

        <div className="flex flex-col items-end shrink-0 gap-1 overflow-visible">
          <span className="font-bold font-mono text-xs text-indigo-600 dark:text-indigo-400" title="Cost per serving">
            ₹{breakdown ? (breakdown.servingCost ?? 0).toFixed(2) : '0.00'}
            <span className="text-[9px] text-slate-400 dark:text-slate-500 font-medium ml-0.5">/srv</span>
          </span>
          
          {/* Compact layout buttons aligned cleanly */}
          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-all" onClick={e => e.stopPropagation()}>
            <button
              onClick={() => togglePinDish(dish)}
              className={`p-0.5 rounded-sm hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer ${dish.pinned ? 'text-amber-500' : 'text-slate-300'}`}
              title="Pin Item"
            >
              <Pin className="h-2.5 w-2.5 fill-current" />
            </button>
            <button
              onClick={() => handleCopyDish(dish)}
              className="p-0.5 rounded-sm hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 cursor-pointer"
              title="Clone"
            >
              <Copy className="h-2.5 w-2.5" />
            </button>
            <button
              onClick={() => handleDeleteDish(dish.id)}
              className="p-0.5 rounded-sm hover:bg-red-50 dark:hover:bg-red-950/25 text-slate-300 hover:text-red-500 cursor-pointer"
              title="Delete"
            >
              <Trash2 className="h-2.5 w-2.5" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div id="dish-builder-layout" className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      
      {/* COLUMN 1: DISH SIDEBAR LIST CATALOGUES (3 of 12 cols, wide ~25%) */}
      <div className="lg:col-span-3 flex flex-col gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl shadow-xs">
        
        {/* Header line */}
        <div className="flex items-center justify-between gap-1 flex-wrap">
          <span className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-wider font-sans">
            Dishes ({dishes.length})
          </span>
          <div className="flex items-center gap-1.5 animate-fadeIn">
            <button
              id="btn-bulk-upload-dishes"
              onClick={() => {
                setBulkErrorMsg(null);
                setRawBulkInput('');
                setBulkParsedDishes([]);
                setIsBulkReviewActive(false);
                setIsBulkUploadOpen(true);
              }}
              className="flex items-center gap-1 px-2.5 py-1 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-350 hover:bg-slate-50 dark:hover:bg-slate-850 hover:text-slate-800 dark:hover:text-white rounded-lg text-[10px] font-bold cursor-pointer transition-all h-7 select-none"
              title="Bulk upload dishes from CSV text format"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload
            </button>
            <button
              id="btn-create-new-dish"
              onClick={handleNewDishClick}
              className="flex items-center gap-1 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold cursor-pointer transition-all active:scale-95 h-7 shadow-sm"
            >
              <Plus className="h-3.5 w-3.5" />
              New
            </button>
          </div>
        </div>

        {/* Custom Search field */}
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            id="dish-sidebar-search"
            type="text"
            placeholder="Search dishes..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full text-xs pl-8 pr-3 py-2 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 rounded-lg focus:outline-hidden focus:border-indigo-500 font-sans"
          />
        </div>

        {/* Horizontal Choice Sorting tabs exactly like the screenshot with rounded capsule buttons */}
        <div className="grid grid-cols-3 gap-1 bg-slate-100/70 p-1 rounded-lg border border-slate-200/40 text-center text-3xs font-bold leading-none select-none">
          <button
            onClick={() => updateSortOption('manual')}
            className={`py-1.5 rounded-md transition-all cursor-pointer ${
              sortOption === 'manual' 
                ? 'bg-white text-slate-850 shadow-xs' 
                : 'text-slate-500 hover:text-slate-850'
            }`}
          >
            Manual
          </button>
          <button
            onClick={() => updateSortOption(sortOption === 'alpha-asc' ? 'alpha-desc' : 'alpha-asc')}
            className={`py-1.5 rounded-md transition-all cursor-pointer ${
              (sortOption === 'alpha-asc' || sortOption === 'alpha-desc') 
                ? 'bg-white text-slate-850 shadow-xs' 
                : 'text-slate-500 hover:text-slate-850'
            }`}
          >
            Name {sortOption === 'alpha-asc' ? '▲' : sortOption === 'alpha-desc' ? '▼' : ''}
          </button>
          <button
            onClick={() => updateSortOption(sortOption === 'cost-asc' ? 'cost-desc' : 'cost-asc')}
            className={`py-1.5 rounded-md transition-all cursor-pointer ${
              (sortOption === 'cost-asc' || sortOption === 'cost-desc') 
                ? 'bg-white text-slate-850 shadow-xs' 
                : 'text-slate-500 hover:text-slate-850'
            }`}
          >
            Cost {sortOption === 'cost-asc' ? '▲' : sortOption === 'cost-desc' ? '▼' : ''}
          </button>
        </div>

        {/* Sidebar Cards wrapper */}
        <div className="flex flex-col gap-4 max-h-[62vh] overflow-y-auto pr-0.5">
          {sortedDishes.length === 0 ? (
            <div className="text-center py-12 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-400 font-mono text-[10px] leading-relaxed">
              No Dishes Found. Create new dish to start.
            </div>
          ) : (
            <>
              {/* SECTION 1: MAIN DISHES (on top) */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between px-1.5 py-1 bg-indigo-55/10 dark:bg-indigo-950/10 border border-slate-150 dark:border-slate-850 rounded-lg">
                  <span className="text-[10px] uppercase font-extrabold tracking-wider text-indigo-700 dark:text-indigo-400 font-sans">
                    Main Dishes ({sortedDishes.filter(d => !d.isBulk).length})
                  </span>
                  <span className="text-[9px] text-slate-400 font-mono font-medium">Plated Servings</span>
                </div>
                {sortedDishes.filter(d => !d.isBulk).length === 0 ? (
                  <div className="text-center py-5 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-405 dark:text-slate-500 font-mono text-[9px] italic">
                    No Main Dishes found
                  </div>
                ) : (
                  sortedDishes.filter(d => !d.isBulk).map(dish => renderDishCard(dish))
                )}
              </div>

              {/* SECTION 2: BULK DISHES (below) */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between px-1.5 py-1 bg-amber-55/10 dark:bg-amber-950/10 border border-slate-150 dark:border-slate-850 rounded-lg">
                  <span className="text-[10px] uppercase font-extrabold tracking-wider text-amber-700 dark:text-amber-500 font-sans">
                    Bulk Dishes ({sortedDishes.filter(d => !!d.isBulk).length})
                  </span>
                  <span className="text-[9px] text-slate-400 font-mono font-medium">Gravies & Bases</span>
                </div>
                {sortedDishes.filter(d => !!d.isBulk).length === 0 ? (
                  <div className="text-center py-5 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-405 dark:text-slate-500 font-mono text-[9px] italic">
                    No Bulk Dishes found
                  </div>
                ) : (
                  sortedDishes.filter(d => !!d.isBulk).map(dish => renderDishCard(dish))
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* COLUMN 2: ACTIVE RECIPE WORKSPACE (6 of 12 cols, wide ~50%) */}
      <div className="lg:col-span-6 flex flex-col gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl shadow-xs">
        {activeDishObj && activeDishBreakdown ? (
          <div className="flex flex-col gap-4">
            
            {/* Title Header */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-850 pb-2.5">
              <div className="flex flex-col flex-1 mr-4">
                <input
                  type="text"
                  value={localFields.name}
                  placeholder="Recipe Title"
                  onChange={e => setLocalFields(prev => ({ ...prev, name: e.target.value }))}
                  onBlur={() => {
                    const trimmed = localFields.name.trim();
                    if (trimmed && trimmed !== (activeDishObj?.name || '')) {
                      handleDirectFieldUpdate('name', trimmed);
                    } else if (!trimmed) {
                      setLocalFields(prev => ({ ...prev, name: activeDishObj?.name || '' }));
                    }
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  className="font-extrabold text-sm sm:text-lg text-slate-850 dark:text-white bg-transparent border-0 focus:bg-slate-50 dark:focus:bg-slate-950/40 rounded px-1 -ml-1 w-full focus:outline-hidden focus:ring-1 focus:ring-indigo-500 font-sans tracking-tight"
                />
                <input
                  type="text"
                  value={localFields.description}
                  placeholder="Add description or notes..."
                  onChange={e => setLocalFields(prev => ({ ...prev, description: e.target.value }))}
                  onBlur={() => {
                    if (localFields.description !== (activeDishObj?.description || '')) {
                      handleDirectFieldUpdate('description', localFields.description);
                    }
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  className="text-[10px] text-slate-400 mt-0.5 font-sans italic bg-transparent border-0 focus:bg-slate-50 dark:focus:bg-slate-950/40 rounded px-1 -ml-1 w-full focus:outline-hidden focus:ring-1 focus:ring-indigo-500"
                />
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  id="btn-add-item-composer"
                  onClick={handleOpenAddIngredientsModal}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-2xs font-black cursor-pointer transition-all active:scale-95 shadow-sm shrink-0"
                >
                  + Add Item
                </button>
              </div>
            </div>

            {/* Matrix Form factors inline editable */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 border-b border-slate-100 dark:border-slate-850 pb-4">
              
              {/* Wastage */}
              <div className="flex flex-col gap-1">
                <span className="text-[9px] font-bold text-slate-400 font-mono uppercase tracking-wider">Wastage %</span>
                <input
                  type="number"
                  value={localFields.wastagePercent}
                  step="any"
                  onChange={e => setLocalFields(prev => ({ ...prev, wastagePercent: e.target.value }))}
                  onBlur={() => {
                    const parsed = parseFloat(localFields.wastagePercent);
                    const resolved = isNaN(parsed) ? 0 : Math.min(100, Math.max(0, parsed));
                    if (resolved !== (activeDishObj?.wastagePercent ?? 0)) {
                      handleDirectFieldUpdate('wastagePercent', resolved.toString());
                    } else {
                      setLocalFields(prev => ({ ...prev, wastagePercent: resolved.toString() }));
                    }
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  className="w-full text-xs px-2.5 py-2 border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 rounded-lg focus:outline-hidden focus:border-indigo-550 font-mono font-medium"
                />
              </div>

              {/* Prep Cost */}
              <div className="flex flex-col gap-1">
                <span className="text-[9px] font-bold text-slate-400 font-mono uppercase tracking-wider">Prep Cost (₹)</span>
                <input
                  type="number"
                  value={localFields.prepCost}
                  step="any"
                  onChange={e => setLocalFields(prev => ({ ...prev, prepCost: e.target.value }))}
                  onBlur={() => {
                    const parsed = parseFloat(localFields.prepCost);
                    const resolved = isNaN(parsed) ? 0 : Math.max(0, parsed);
                    if (resolved !== (activeDishObj?.prepCost ?? 0)) {
                      handleDirectFieldUpdate('prepCost', resolved.toString());
                    } else {
                      setLocalFields(prev => ({ ...prev, prepCost: resolved.toString() }));
                    }
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  className="w-full text-xs px-2.5 py-2 border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 rounded-lg focus:outline-hidden focus:border-indigo-550 font-mono font-medium"
                />
              </div>

              {/* Overheads */}
              <div className="flex flex-col gap-1">
                <span className="text-[9px] font-bold text-slate-400 font-mono uppercase tracking-wider">Overheads (₹)</span>
                <input
                  type="number"
                  value={localFields.overheads}
                  step="any"
                  onChange={e => setLocalFields(prev => ({ ...prev, overheads: e.target.value }))}
                  onBlur={() => {
                    const parsed = parseFloat(localFields.overheads);
                    const resolved = isNaN(parsed) ? 0 : Math.max(0, parsed);
                    if (resolved !== (activeDishObj?.overheads ?? 0)) {
                      handleDirectFieldUpdate('overheads', resolved.toString());
                    } else {
                      setLocalFields(prev => ({ ...prev, overheads: resolved.toString() }));
                    }
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  className="w-full text-xs px-2.5 py-2 border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 rounded-lg focus:outline-hidden focus:border-indigo-550 font-mono font-medium"
                />
              </div>
            </div>

            {/* Bulk and Portioning specifications */}
            <div className="bg-indigo-50/20 dark:bg-indigo-950/10 border border-indigo-100/50 dark:border-indigo-900/30 rounded-2xl p-4 flex flex-col gap-3 mt-1 shadow-xs">
              <div className="flex items-center justify-between">
                <div className="flex flex-col">
                  <span className="text-[10px] uppercase font-extrabold tracking-wider text-indigo-700 dark:text-indigo-400 font-mono">
                    Dish Yield & Portion Configuration
                  </span>
                  <span className="text-[10px] text-slate-400 font-sans mt-0.5">
                    Configure if this dish is prepared in bulk (e.g. sauce, gravy) or as single servings
                  </span>
                </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 bg-slate-100/60 dark:bg-slate-950/40 p-1 rounded-lg border border-slate-200/40">
                <button
                  type="button"
                  onClick={async () => {
                    setLocalFields(prev => ({ ...prev, isBulk: false }));
                    handleDirectFieldUpdate('isBulk', false);
                  }}
                  className={`px-3 py-1.5 rounded-md font-sans text-xs font-bold cursor-pointer transition-all border-none ${
                    !localFields.isBulk 
                      ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs' 
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 bg-transparent'
                  }`}
                >
                  Main Dish
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setLocalFields(prev => ({ ...prev, isBulk: true }));
                    handleDirectFieldUpdate('isBulk', true);
                  }}
                  className={`px-3 py-1.5 rounded-md font-sans text-xs font-bold cursor-pointer transition-all border-none ${
                    localFields.isBulk 
                      ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs' 
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 bg-transparent'
                  }`}
                >
                  Bulk Dish
                </button>
              </div>
              </div>

              {localFields.isBulk ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1 border-t border-indigo-100/30">
                  {/* Bulk Yield Amount */}
                  <div className="flex flex-col gap-1">
                    <span className="text-[9px] font-bold text-slate-405 font-mono uppercase">Bulk Yield Amount</span>
                    <input
                      type="number"
                      value={localFields.yieldQuantity}
                      step="any"
                      onChange={e => setLocalFields(prev => ({ ...prev, yieldQuantity: e.target.value }))}
                      onBlur={() => {
                        const parsed = parseFloat(localFields.yieldQuantity);
                        const resolved = isNaN(parsed) ? 1 : Math.max(0.001, parsed);
                        if (resolved !== (activeDishObj?.yieldQuantity ?? 1)) {
                          handleDirectFieldUpdate('yieldQuantity', resolved.toString());
                        } else {
                          setLocalFields(prev => ({ ...prev, yieldQuantity: resolved.toString() }));
                        }
                      }}
                      className="w-full text-xs px-2.5 py-2 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-850 dark:text-slate-200 rounded-lg focus:outline-hidden font-mono font-medium"
                    />
                  </div>

                  {/* Bulk Yield Unit selector */}
                  <div className="flex flex-col gap-1">
                    <span className="text-[9px] font-bold text-slate-405 font-mono uppercase">Bulk Yield Unit</span>
                    <select
                      value={localFields.yieldUnit}
                      onChange={e => {
                        const val = e.target.value;
                        setLocalFields(prev => ({ ...prev, yieldUnit: val }));
                        handleDirectFieldUpdate('yieldUnit', val);
                      }}
                      className="w-full text-xs px-2.5 py-2.5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-850 dark:text-slate-200 rounded-lg focus:outline-hidden font-medium cursor-pointer"
                    >
                      <option value="kg">kg</option>
                      <option value="g">g</option>
                      <option value="l">L</option>
                      <option value="ml">ml</option>
                      <option value="piece">pieces</option>
                    </select>
                  </div>

                  {/* Servings Count */}
                  <div className="flex flex-col gap-1">
                    <span className="text-[9px] font-bold text-slate-450 font-mono uppercase">Servings in 1 Bulk Dish</span>
                    <input
                      type="number"
                      value={localFields.servingsCount}
                      step="any"
                      onChange={e => setLocalFields(prev => ({ ...prev, servingsCount: e.target.value }))}
                      onBlur={() => {
                        const parsed = parseFloat(localFields.servingsCount);
                        const resolved = isNaN(parsed) ? 1 : Math.max(1, parsed);
                        if (resolved !== (activeDishObj?.servingsCount ?? 1)) {
                          handleDirectFieldUpdate('servingsCount', resolved.toString());
                        } else {
                          setLocalFields(prev => ({ ...prev, servingsCount: resolved.toString() }));
                        }
                      }}
                      className="w-full text-xs px-2.5 py-2 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-850 dark:text-slate-200 rounded-lg focus:outline-hidden font-mono font-medium"
                    />
                  </div>

                  {/* Description of portioning */}
                  <div className="md:col-span-3 bg-indigo-50/40 dark:bg-indigo-950/20 p-2.5 rounded-xl border border-indigo-100/30 text-[10px] text-slate-600 dark:text-slate-350 flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-indigo-500 shrink-0"></span>
                    <span>
                      <strong>Portion layout:</strong> 1 Serving size ={' '}
                      <span className="font-mono font-bold">
                        {((parseFloat(localFields.yieldQuantity) || 1) / (parseFloat(localFields.servingsCount) || 1)).toFixed(3)} {localFields.yieldUnit}
                      </span>{' '}
                      (approx.{' '}
                      <span className="font-mono font-extrabold text-[#7444c0] dark:text-indigo-400">
                        ₹{(activeDishBreakdown ? (activeDishBreakdown.totalCost / (parseFloat(localFields.servingsCount) || 1)) : 0).toFixed(2)}
                      </span>{' '}
                      per serving of the total recipe cost ₹{activeDishBreakdown?.totalCost?.toFixed(2)})
                    </span>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 border-t border-indigo-100/30">
                  {/* Single Serving Yield */}
                  <div className="flex flex-col gap-1">
                    <span className="text-[9px] font-bold text-slate-450 font-mono uppercase">Yield Portions (Servings)</span>
                    <input
                      type="number"
                      value={localFields.yieldQuantity}
                      step="any"
                      onChange={e => setLocalFields(prev => ({ ...prev, yieldQuantity: e.target.value }))}
                      onBlur={() => {
                        const parsed = parseFloat(localFields.yieldQuantity);
                        const resolved = isNaN(parsed) ? 1 : Math.max(0.001, parsed);
                        if (resolved !== (activeDishObj?.yieldQuantity ?? 1)) {
                          handleDirectFieldUpdate('yieldQuantity', resolved.toString());
                        } else {
                          setLocalFields(prev => ({ ...prev, yieldQuantity: resolved.toString() }));
                        }
                      }}
                      className="w-full text-xs px-2.5 py-2 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-850 dark:text-slate-200 rounded-lg focus:outline-hidden font-mono font-medium"
                    />
                  </div>

                  {/* Display per portion */}
                  <div className="bg-slate-50 dark:bg-slate-900/40 p-2.5 rounded-xl border border-slate-200/50 dark:border-slate-800 text-[10px] text-slate-500 font-sans flex items-center gap-1.5 self-end h-[38px]">
                    <span className="h-1.5 w-1.5 rounded-full bg-slate-400 shrink-0"></span>
                    <span>
                      1 Serving cost is{' '}
                      <span className="font-mono font-bold text-[#7444c0] dark:text-indigo-400">
                        ₹{(activeDishBreakdown ? (activeDishBreakdown.totalCost / (parseFloat(localFields.yieldQuantity) || 1)) : 0).toFixed(2)}
                      </span>
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* List Composer Ingredients */}
            <div className="flex flex-col gap-2 mt-2">
              <span className="text-[10px] font-bold text-slate-405 dark:text-slate-400 uppercase tracking-widest block font-mono">
                Ingredients & Sub-dishes
              </span>

              <div className="flex flex-col gap-2 max-h-[46vh] overflow-y-auto pr-0.5">
                {activeDishBreakdown.ingredientDetails.length === 0 ? (
                  <div className="text-center py-16 border-2 border-dashed border-slate-150 dark:border-slate-800 rounded-2xl flex flex-col items-center justify-center p-4">
                    <span className="text-xs font-bold text-slate-400">This recipe composer is empty.</span>
                    <button
                      onClick={handleOpenAddIngredientsModal}
                      className="mt-3 px-3 py-1.5 bg-indigo-50 border border-indigo-150 text-indigo-700 hover:bg-indigo-100 rounded-lg text-2xs font-extrabold cursor-pointer transition-all"
                    >
                      Browse ingredients to add
                    </button>
                  </div>
                ) : (
                  activeDishBreakdown.ingredientDetails.map((det) => {
                    const matchedUnit = det.itemType === 'ingredient'
                      ? ingredients.find(i => i.id === det.itemId)?.unit
                      : dishes.find(d => d.id === det.itemId)?.yieldUnit;
                    const displayUnit = matchedUnit || 'unit';

                    return (
                      <div
                        key={det.mappingId}
                        className="bg-white dark:bg-slate-900 border border-slate-150 dark:border-slate-800 hover:border-slate-205 rounded-xl p-3 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs transition-all shadow-3xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 md:max-w-[45%]">
                          {det.itemType === 'dish' ? (
                            <span className="text-[8px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded shrink-0 select-none">
                              Dish
                            </span>
                          ) : (
                            <span className="text-[8px] font-black uppercase tracking-wider bg-sky-100 text-sky-800 px-1.5 py-0.5 rounded shrink-0 select-none">
                              Raw
                            </span>
                          )}
                          <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                            {det.name}
                          </span>
                        </div>

                        {/* Direct editing line elements */}
                        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                          <input
                            type="number"
                            data-mapping-id={det.mappingId}
                            value={localQuantities[det.mappingId] ?? det.requestedQuantity.toString()}
                            step="any"
                            onChange={e => {
                              const val = e.target.value;
                              setLocalQuantities(prev => ({ ...prev, [det.mappingId]: val }));
                            }}
                            onBlur={() => {
                              const valStr = localQuantities[det.mappingId] ?? '';
                              const parsedQty = parseFloat(valStr);
                              const resolvedQty = isNaN(parsedQty) ? 0 : parsedQty;
                              if (resolvedQty !== det.requestedQuantity) {
                                handleInlineMappingChange(det.mappingId, valStr, det.requestedUnit);
                              }
                            }}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                e.currentTarget.blur();
                              }
                            }}
                            className="w-16 px-1.5 py-1 text-center font-mono text-xs border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 rounded-md focus:outline-hidden focus:border-indigo-500"
                          />
                          <select
                            value={det.requestedUnit}
                            onChange={e => {
                              const valStr = localQuantities[det.mappingId] ?? det.requestedQuantity.toString();
                              handleInlineMappingChange(det.mappingId, valStr, e.target.value);
                            }}
                            className="text-xs px-1.5 py-1 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-850 dark:text-slate-200 rounded-md focus:outline-hidden font-medium cursor-pointer"
                          >
                            <option value="kg">kg</option>
                            <option value="g">g</option>
                            <option value="l">L</option>
                            <option value="ml">ml</option>
                            <option value="piece">pcs</option>
                            <option value="packet font-sans">packet</option>
                            {det.itemType === 'dish' && (
                              <option value="serving">serving</option>
                            )}
                          </select>
                          <span className="text-[10px] text-slate-400 font-mono select-none pl-0.5">
                            @ ₹{(() => {
                              if (det.itemType === 'dish') {
                                const subDish = dishes.find(d => d.id === det.itemId);
                                if (subDish && (det.requestedUnit === 'serving' || det.requestedUnit === 'servings')) {
                                  return subDish.isBulk 
                                    ? ((calculatedCosts[subDish.id]?.totalCost || 0) / (subDish.servingsCount || 1)) 
                                    : (calculatedCosts[subDish.id]?.totalCost || 0);
                                }
                              }
                              return det.baseUnitCost;
                            })().toFixed(2)} / {det.requestedUnit === 'serving' || det.requestedUnit === 'servings' ? 'serving' : displayUnit}
                          </span>
                        </div>

                        {/* Price point and deletion controls */}
                        <div className="flex items-center gap-3 shrink-0 justify-end">
                          <span className="font-bold font-mono text-slate-850 dark:text-slate-100 text-right pr-1">
                            ₹{det.calculatedCost.toFixed(2)}
                          </span>
                          <button
                            onClick={() => handleDeleteSubMapping(det.mappingId)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20 border border-transparent hover:border-red-100 dark:hover:border-red-900/30 cursor-pointer transition-all shrink-0"
                            title="Remove"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="text-center py-24 text-slate-400 flex flex-col items-center justify-center gap-3 bg-slate-50/20 dark:bg-slate-900/10 rounded-2xl border border-dashed border-slate-200 dark:border-slate-850">
            <svg className="w-12 h-12 text-slate-300 dark:text-slate-800" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
            </svg>
            <div className="flex flex-col gap-1 max-w-xs">
              <span className="text-xs font-bold text-slate-705 dark:text-slate-300">No active recipe selected</span>
              <span className="text-[10px] font-mono leading-normal text-slate-400">
                To begin pricing food products, pick a recipe block card on the left panel or create a blank one.
              </span>
            </div>
          </div>
        )}
      </div>

      {/* COLUMN 3: STICKY REAL-TIME COST COMPILER & PROFIT SLIDER (3 of 12 cols, wide ~25%) */}
      <div className="lg:col-span-3 flex flex-col">
        <div className="lg:sticky lg:top-20 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4.5 rounded-2xl shadow-xs flex flex-col gap-4">
          
          <div className="flex flex-col border-b border-slate-100 dark:border-slate-850 pb-2.5">
            <span className="text-[10px] uppercase font-bold text-slate-400 font-mono tracking-wider">
              Total Cost Per Serving
            </span>
            <span className="text-2xl sm:text-3xl font-black font-sans text-indigo-650 dark:text-indigo-400 mt-1 leading-none">
              ₹{activeDishBreakdown ? (activeDishBreakdown.servingCost ?? 0).toFixed(2) : '0.00'}
            </span>
            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium font-sans mt-2 leading-none">
              Total Dish Cost:{' '}
              <span className="font-semibold font-mono text-slate-600 dark:text-slate-350">
                ₹{totalRecipeCost.toFixed(2)}
              </span>{' '}
              for{' '}
              <span className="font-bold underline decoration-indigo-305 dark:decoration-indigo-750">
                {activeDishObj 
                  ? activeDishObj.isBulk 
                    ? `${activeDishObj.servingsCount ?? 1} servings` 
                    : `${activeDishObj.yieldQuantity ?? 1} servings`
                  : '0 servings'}
              </span>
            </span>
          </div>

          {activeDishObj && activeDishBreakdown ? (
            <div className="flex flex-col gap-4">
              
              {/* Detailed Breakdown items */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[9px] uppercase font-extrabold font-mono text-slate-400 tracking-wider">
                  Ingredient Breakdown
                </span>
                
                <div className="flex flex-col gap-1.5 max-h-36 overflow-y-auto font-mono text-[10px] text-slate-600 dark:text-slate-400 border border-slate-100 dark:border-slate-850/50 p-2 rounded-xl bg-slate-50/20">
                  {activeDishBreakdown.ingredientDetails.length === 0 ? (
                    <span className="text-3xs text-slate-400 italic">No elements compiled.</span>
                  ) : (
                    activeDishBreakdown.ingredientDetails.map((det) => (
                      <div key={det.mappingId} className="flex justify-between items-center bg-white dark:bg-slate-950 p-1.5 border border-slate-150/50 rounded-lg">
                        <span className="font-bold truncate max-w-[65%] text-slate-700 dark:text-slate-300">{det.name}</span>
                        <div className="flex items-center gap-1">
                          <span className="text-slate-400 text-3xs font-sans">({det.requestedQuantity} {det.requestedUnit})</span>
                          <span className="font-bold font-mono text-slate-805 dark:text-slate-200">₹{det.calculatedCost.toFixed(2)}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Formula totals compilation */}
              <div className="flex flex-col gap-2 font-mono text-[11px] leading-relaxed border-t border-slate-100 dark:border-slate-850 pt-3">
                <div className="flex justify-between text-slate-550 dark:text-slate-400">
                  <span>Raw total</span>
                  <span className="font-bold">₹{activeDishBreakdown.ingredientsSubtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-slate-550 dark:text-slate-400">
                  <span>Wastage ({activeDishObj.wastagePercent ?? 0}%)</span>
                  <span className="font-bold">₹{activeDishBreakdown.wastageCost.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-slate-550 dark:text-slate-400">
                  <span>Prep cost</span>
                  <span className="font-bold">₹{Number(activeDishObj.prepCost ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-slate-550 dark:text-slate-400">
                  <span>Overheads</span>
                  <span className="font-bold">₹{Number(activeDishObj.overheads ?? 0).toFixed(2)}</span>
                </div>

                <div className="border-t border-dashed border-slate-200 dark:border-slate-850 pt-2 flex justify-between font-bold text-xs text-slate-850 dark:text-white leading-none">
                  <span>Total</span>
                  <span>₹{totalRecipeCost.toFixed(2)}</span>
                </div>
              </div>

              {/* PROFIT MARGIN CALCULATOR SECTOR */}
              <div className="bg-[#EBF5F0] dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/25 p-3 rounded-2xl flex flex-col gap-2">
                <span className="text-[10px] font-black uppercase text-emerald-800 dark:text-emerald-400 font-mono tracking-widest pl-0.5 select-none">
                  Profit Calculator
                </span>

                <div className="flex flex-col gap-1 mt-1">
                  <div className="flex items-center justify-between">
                    <input
                      type="range"
                      min="5"
                      max="90"
                      value={targetMargin}
                      onChange={e => {
                        const val = parseInt(e.target.value);
                        setTargetMargin(val);
                        localStorage.setItem('recipeCostSelectedMargin', val.toString());
                      }}
                      className="w-[75%] accent-emerald-600 dark:accent-emerald-400 cursor-pointer h-1 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none font-mono"
                    />
                    <span className="text-xs font-black text-emerald-700 dark:text-emerald-300 font-mono text-right shrink-0">
                      {targetMargin}%
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-2 font-sans mt-1">
                  <div className="flex justify-between items-center text-slate-700 dark:text-slate-400">
                    <span className="text-2xs font-semibold">Selling Price</span>
                    <span className="text-xs font-bold font-mono text-emerald-700 dark:text-emerald-300">
                      ₹{sellingPrice.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-slate-700 dark:text-slate-400">
                    <span className="text-2xs font-semibold">Profit</span>
                    <span className="text-xs font-bold font-mono text-emerald-700 dark:text-emerald-300">
                      ₹{calculatedProfit.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-slate-700 dark:text-slate-400">
                    <span className="text-2xs font-semibold">Margin</span>
                    <span className="text-xs font-bold font-mono text-emerald-700 dark:text-emerald-300">
                      {targetMargin}%
                    </span>
                  </div>
                </div>
              </div>

            </div>
          ) : (
            <div className="text-center py-16 text-slate-40s font-mono text-3xs italic leading-normal">
              Select or build a recipe card layout to active mathematical costing formulas.
            </div>
          )}
        </div>
      </div>

      {/* DIALOG 1: NEW / EDIT RECIPE CARD DETAILS */}
      {isDishFormOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
          <form 
            onSubmit={handleSaveDish}
            className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-slate-205 dark:border-slate-800 p-6 flex flex-col gap-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-150 dark:border-slate-800 pb-3 leading-none">
              <span className="font-extrabold text-sm sm:text-base text-slate-850 dark:text-white">
                {editingDish ? `Configure "${editingDish.name}"` : 'Add New Recipe Blueprint'}
              </span>
              <button
                type="button"
                onClick={() => setIsDishFormOpen(false)}
                className="p-1 rounded-md text-slate-450 hover:text-slate-850 dark:hover:text-white cursor-pointer"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            <div className="flex flex-col gap-3.5 overflow-y-auto max-h-[70vh]">
              <div className="flex flex-col gap-1">
                <label className="text-[9px] uppercase font-bold text-slate-405 dark:text-slate-500 font-mono">Recipe Title</label>
                <input
                  type="text"
                  value={dishFormData.name}
                  onChange={(e) => setDishFormData(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g. Makhani Gravy Base"
                  className="text-xs px-3 py-2 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 rounded-lg focus:outline-hidden focus:border-indigo-500 font-semibold"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[9px] uppercase font-bold text-slate-405 dark:text-slate-500 font-mono">Description / Notes</label>
                <textarea
                  value={dishFormData.description}
                  onChange={(e) => setDishFormData(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="e.g. Master butter gravy block for curries base"
                  rows={2}
                  className="text-xs px-3 py-2 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-205 rounded-lg focus:outline-hidden focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[9px] uppercase font-bold text-slate-405 dark:text-slate-500 font-mono">Wastage %</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="100"
                    value={dishFormData.wastagePercent}
                    onChange={(e) => setDishFormData(prev => ({ ...prev, wastagePercent: e.target.value }))}
                    className="text-xs px-3 py-2 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-808 dark:text-slate-200 rounded-lg focus:outline-hidden focus:border-indigo-500 font-mono"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[9px] uppercase font-bold text-slate-405 dark:text-slate-500 font-mono">Prep Labor Cost (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={dishFormData.prepCost}
                    onChange={(e) => setDishFormData(prev => ({ ...prev, prepCost: e.target.value }))}
                    className="text-xs px-3 py-2 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-808 dark:text-slate-200 rounded-lg focus:outline-hidden focus:border-indigo-500 font-mono"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[9px] uppercase font-bold text-slate-405 dark:text-slate-500 font-mono">Overheads (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={dishFormData.overheads}
                    onChange={(e) => setDishFormData(prev => ({ ...prev, overheads: e.target.value }))}
                    className="text-xs px-3 py-2 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-808 dark:text-slate-200 rounded-lg focus:outline-hidden focus:border-indigo-500 font-mono"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[9px] uppercase font-bold text-slate-405 dark:text-slate-500 font-mono">Yield Quantity</label>
                  <input
                    type="number"
                    step="0.01"
                    value={dishFormData.yieldQuantity}
                    onChange={(e) => setDishFormData(prev => ({ ...prev, yieldQuantity: e.target.value }))}
                    className="text-xs px-3 py-2 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-808 dark:text-slate-200 rounded-lg focus:outline-hidden focus:border-indigo-500 font-mono"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-2 mt-1">
                <span className="text-[9px] font-bold text-slate-405 dark:text-slate-500 font-mono uppercase">Categorize Dish As</span>
                <div className="grid grid-cols-2 gap-2 bg-slate-100/60 dark:bg-slate-950/40 p-1 rounded-lg border border-slate-200/40">
                  <button
                    type="button"
                    onClick={() => setDishFormData(prev => ({ ...prev, isBulk: false }))}
                    className={`py-2 rounded-md font-sans text-xs font-bold cursor-pointer transition-all border-none ${
                      !dishFormData.isBulk 
                        ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs' 
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 bg-transparent'
                    }`}
                  >
                    Main Dish (Serving)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDishFormData(prev => ({ ...prev, isBulk: true }))}
                    className={`py-2 rounded-md font-sans text-xs font-bold cursor-pointer transition-all border-none ${
                      dishFormData.isBulk 
                        ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs' 
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 bg-transparent'
                    }`}
                  >
                    Bulk Dish (Gravy/Base)
                  </button>
                </div>
              </div>

              {dishFormData.isBulk && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <label className="text-[9px] uppercase font-bold text-slate-405 dark:text-slate-500 font-mono">Bulk Yield Unit</label>
                    <select
                      value={dishFormData.yieldUnit}
                      onChange={(e) => setDishFormData(prev => ({ ...prev, yieldUnit: e.target.value }))}
                      className="text-xs px-3 py-2 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-808 dark:text-slate-200 rounded-lg focus:outline-hidden cursor-pointer font-medium"
                    >
                      <option value="kg">kg</option>
                      <option value="g">g</option>
                      <option value="l">L</option>
                      <option value="ml">ml</option>
                      <option value="piece">pieces</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[9px] uppercase font-bold text-slate-405 dark:text-slate-500 font-mono">Servings in 1 Bulk Dish</label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      value={dishFormData.servingsCount}
                      onChange={(e) => setDishFormData(prev => ({ ...prev, servingsCount: e.target.value }))}
                      className="text-xs px-3 py-2 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-808 dark:text-slate-200 rounded-lg focus:outline-hidden font-mono"
                    />
                  </div>
                </div>
              )}

              {!dishFormData.isBulk && (
                <div className="flex flex-col gap-1">
                  <label className="text-[9px] uppercase font-bold text-slate-405 dark:text-slate-500 font-mono">Yield Unit</label>
                  <input
                    type="text"
                    value={dishFormData.yieldUnit}
                    onChange={(e) => setDishFormData(prev => ({ ...prev, yieldUnit: e.target.value }))}
                    placeholder="e.g. serving, kg, piece"
                    className="text-xs px-3 py-2 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-808 dark:text-slate-200 rounded-lg focus:outline-hidden font-medium"
                  />
                </div>
              )}

              {dishError && (
                <span className="text-[10px] text-red-500 font-semibold font-mono leading-none">{dishError}</span>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-150 dark:border-slate-800 pt-3.5">
              <button
                type="button"
                onClick={() => setIsDishFormOpen(false)}
                className="px-4 py-2 border border-transparent bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-350 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-755 text-white rounded-lg text-xs font-semibold cursor-pointer shadow-sm"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DIALOG 2: MULTI-SELECT ITEM COMPOSER MODEL LISTING */}
      {isAddIngredientOpen && resolvedActiveDishId && (
        <div id="multi-select-modal" className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl border border-slate-250 dark:border-slate-800 p-6 flex flex-col gap-4 shadow-xl max-h-[85vh]">
            
            <div className="flex items-center justify-between border-b border-slate-150 dark:border-slate-800 pb-3 leading-none">
              <div className="flex flex-col">
                <span className="font-extrabold text-sm sm:text-base text-slate-850 dark:text-white">Multi-Select Composer</span>
                <span className="text-[10px] text-slate-400 font-mono mt-0.5">Select materials to add to {activeDishObj?.name}</span>
              </div>
              <button
                type="button"
                onClick={() => setIsAddIngredientOpen(false)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-650 dark:hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <input
              type="text"
              placeholder="Type to filter ingredients..."
              value={multiSelectSearch}
              onChange={(e) => setMultiSelectSearch(e.target.value)}
              className="text-xs px-3 py-2 border border-slate-205 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-805 dark:text-slate-200 rounded-lg focus:outline-hidden focus:border-indigo-500 font-medium"
            />

            <div className="flex-1 overflow-y-auto max-h-[40vh] border border-slate-150 dark:border-slate-800 p-2 rounded-xl flex flex-col gap-2.5 bg-slate-50/20">
              
              {/* RAW SECTION */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[9px] font-bold font-mono text-slate-400 uppercase tracking-widest pl-1">
                  Master Key Materials ({displayAddableIngredients.length})
                </span>
                <div className="flex flex-col gap-1.5">
                  {displayAddableIngredients.map(ing => {
                    const isSelected = !!selectedItemsMap[ing.id];
                    const config = selectedItemsMap[ing.id];
                    
                    return (
                      <div 
                        key={ing.id}
                        className={`p-2.5 border rounded-lg transition-all flex items-center justify-between gap-3 text-xs ${
                          isSelected 
                            ? 'border-indigo-400 bg-indigo-50/10' 
                            : 'border-slate-150 bg-white dark:bg-slate-950 hover:bg-slate-50/40'
                        }`}
                      >
                        <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0 font-medium">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectItem(ing.id, 'ingredient', ing.unit)}
                            className="h-4 w-4 rounded-sm border-slate-350 text-indigo-600 focus:ring-0 cursor-pointer"
                          />
                          <div className="flex flex-col min-w-0 leading-none">
                            <span className="font-bold truncate text-slate-800 dark:text-slate-100">{ing.name}</span>
                            <span className="text-[9px] text-slate-400 font-mono mt-1">Unit: {(/^\d+$/.test(ing.unit) || !isNaN(Number(ing.unit))) ? 'kg' : ing.unit} | ₹{ing.pricePerUnit.toFixed(2)}/unit</span>
                          </div>
                        </label>
                        
                        {isSelected && config && (
                          <div className="flex items-center gap-1 shrink-0 animate-fadeIn" onClick={e => e.preventDefault()}>
                            <input
                              type="number"
                              value={config.quantity}
                              min="0"
                              step="any"
                              onChange={(e) => handleUpdateModalItemQty(ing.id, e.target.value)}
                              className="w-16 px-1.5 py-1 text-center font-mono text-xs border border-slate-200 dark:border-slate-850 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-250 rounded-md focus:outline-hidden"
                            />
                            <select
                              value={config.unit}
                              onChange={(e) => handleUpdateModalItemUnit(ing.id, e.target.value)}
                              className="text-xs px-1.5 py-1 border border-slate-200 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-250 rounded-md cursor-pointer font-medium"
                            >
                              <option value="kg">kg</option>
                              <option value="g">g</option>
                              <option value="l font-sans">L</option>
                              <option value="ml font-sans">ml</option>
                              <option value="piece">pcs</option>
                            </select>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* OTHER DISHES */}
              {displayAddableDishes.length > 0 && (
                <div className="flex flex-col gap-1.5 mt-2">
                  <span className="text-[9px] font-bold font-mono text-slate-400 uppercase tracking-widest pl-1">
                    Incorporated Sub-Dishes ({displayAddableDishes.length})
                  </span>
                  <div className="flex flex-col gap-1.5">
                    {displayAddableDishes.map(dish => {
                      const isSelected = !!selectedItemsMap[dish.id];
                      const config = selectedItemsMap[dish.id];

                      return (
                        <div 
                          key={dish.id}
                          className={`p-2.5 border rounded-lg transition-all flex items-center justify-between gap-3 text-xs ${
                            isSelected 
                              ? 'border-indigo-400 bg-indigo-50/10' 
                              : 'border-slate-150 bg-white dark:bg-slate-950 hover:bg-slate-50/40'
                          }`}
                        >
                          <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0 font-medium">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleSelectItem(dish.id, 'dish', 'serving')}
                              className="h-4 w-4 rounded-sm border-slate-350 text-indigo-600 focus:ring-0 cursor-pointer"
                            />
                            <div className="flex flex-col min-w-0 leading-none">
                              <span className="font-bold truncate text-slate-800 dark:text-slate-100">{dish.name}</span>
                              <span className="text-[9px] text-slate-400 font-mono mt-1">Serving unit: {dish.yieldUnit || 'serving'}</span>
                            </div>
                          </label>
                          
                          {isSelected && config && (
                            <div className="flex items-center gap-1 shrink-0 animate-fadeIn" onClick={e => e.preventDefault()}>
                              <input
                                type="number"
                                value={config.quantity}
                                min="0"
                                step="any"
                                onChange={(e) => handleUpdateModalItemQty(dish.id, e.target.value)}
                                className="w-16 px-1.5 py-1 text-center font-mono text-xs border border-slate-205 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 rounded-md focus:outline-hidden"
                              />
                              <select
                                value={config.unit}
                                onChange={(e) => handleUpdateModalItemUnit(dish.id, e.target.value)}
                                className="text-xs px-1.5 py-1 border border-slate-200 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 rounded-md cursor-pointer font-medium"
                              >
                                <option value="serving">serving</option>
                                <option value="kg">kg</option>
                                <option value="g">g</option>
                                <option value="l">L</option>
                                <option value="ml">ml</option>
                                <option value="piece">pcs</option>
                              </select>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

            </div>

            {modalError && (
              <span className="text-[10px] text-red-500 font-semibold font-mono flex items-center gap-1 leading-none">
                <AlertCircle className="h-3.5 w-3.5" />
                {modalError}
              </span>
            )}

            <div className="flex justify-end gap-2 border-t border-slate-150 dark:border-slate-805 pt-3.5">
              <button
                type="button"
                onClick={() => setIsAddIngredientOpen(false)}
                className="px-4 py-2 border border-transparent bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveMultiSelect}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-755 text-white rounded-lg text-xs font-semibold cursor-pointer shadow-sm"
              >
                Compose quantities
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. BULK RECIPE UPLOAD MODAL */}
      {isBulkUploadOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-fadeIn text-slate-800">
          <div className="bg-white dark:bg-slate-900 w-full max-w-3xl rounded-2xl shadow-xl border border-slate-150 dark:border-slate-800 flex flex-col max-h-[90vh] overflow-hidden animate-scaleUp">
            
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-150 dark:border-slate-805 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Upload className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                <span className="font-extrabold text-sm sm:text-base text-slate-850 dark:text-slate-105">
                  Bulk Recipe & Ingredients Upload
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsBulkUploadOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-105 text-slate-400 hover:text-slate-600 transition-all cursor-pointer"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto flex-1 flex flex-col gap-4">
              
              {!isBulkReviewActive ? (
                <>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Paste your recipes and ingredients below in commas-separated values (CSV) format. Multiple rows with matching **Dish Name** will bundle under a single recipe.
                  </p>

                  {/* Sample / Template Guideline */}
                  <div className="bg-slate-50 dark:bg-slate-955 p-3.5 rounded-xl border border-slate-200/50">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1 font-mono">
                      Expected Format Examples:
                    </span>
                    <pre className="text-[10px] sm:text-xs font-mono text-slate-600 dark:text-slate-300 leading-normal select-all">
{`Dish Name, Ingredient Name, Quantity, Unit
Butter Chicken, Chicken, 500, g
Butter Chicken, Butter, 100, g
Butter Chicken, Cream, 50, ml
Veg Salad, Lettuce, 150, g
Veg Salad, Tomato, 100, g`}
                    </pre>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-bold uppercase tracking-wide text-slate-405 font-mono select-none pl-1">
                      Paste CSV Content Here:
                    </label>
                    <textarea
                      value={rawBulkInput}
                      onChange={(e) => setRawBulkInput(e.target.value)}
                      placeholder="Dish Name, Ingredient Name, Quantity, Unit..."
                      className="w-full text-xs font-mono p-3.5 border border-slate-205 dark:border-slate-800 bg-slate-55 dark:bg-slate-950 rounded-xl focus:outline-hidden focus:border-indigo-500 h-64 resize-none shadow-3xs text-slate-800 dark:text-slate-100"
                    />
                  </div>

                  {/* Drag/Drop csv file simulator */}
                  <div className="flex items-center justify-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl p-4 text-center">
                    <input
                      type="file"
                      accept=".csv,.txt"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const reader = new FileReader();
                          reader.onload = (evt) => {
                            const text = evt.target?.result as string;
                            setRawBulkInput(text);
                          };
                          reader.readAsText(file);
                        }
                      }}
                      className="hidden"
                      id="bulk-dish-file-selector"
                    />
                    <label
                      htmlFor="bulk-dish-file-selector"
                      className="text-[11px] font-bold text-indigo-600 hover:text-indigo-700 cursor-pointer select-none flex items-center gap-1.5"
                    >
                      <Upload className="h-4 w-4" />
                      Or click here to import from a local CSV / TXT file
                    </label>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-slate-800 dark:text-slate-105 uppercase tracking-wide leading-none">
                      Validate & Map Ingredients ({bulkParsedDishes.length} Dishes parsed)
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsBulkReviewActive(false)}
                      className="text-xs text-indigo-600 hover:text-indigo-700 font-bold select-none cursor-pointer"
                    >
                      ← Back to editor
                    </button>
                  </div>

                  <p className="text-xs text-slate-500 leading-normal">
                    We've parsed the dishes below. If any raw ingredient wasn't found in your Master raw ingredients catalogue, its quantity is automatically highlighted as **0**. You must either **create it**, **map it to an existing ingredient**, or **remove it** from the recipe list before you are allowed to Save.
                  </p>

                  <div className="flex flex-col gap-3.5 max-h-[44vh] overflow-y-auto pr-1">
                    {bulkParsedDishes.map((dish, dIdx) => {
                      const hasUnresolved = dish.ingredients.some(ing => ing.matchedId === null);

                      return (
                        <div key={dIdx} className="bg-slate-50 dark:bg-slate-955 border border-slate-200/60 dark:border-slate-805 rounded-xl p-4 flex flex-col gap-2 shadow-2xs">
                          <div className="flex items-center justify-between">
                            <span className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-50 leading-none">
                              🥣 {dish.name}
                            </span>
                            {hasUnresolved ? (
                              <span className="text-[9px] bg-red-50 text-red-600 px-2 py-0.5 rounded font-black uppercase tracking-wider font-mono">
                                Unresolved
                              </span>
                            ) : (
                              <span className="text-[9px] bg-emerald-50 text-emerald-605 px-2 py-0.5 rounded font-black uppercase tracking-wider font-mono">
                                Ready
                              </span>
                            )}
                          </div>

                          {/* Ingredients list under this dish */}
                          <div className="flex flex-col gap-1.5 mt-1 border-t border-slate-200/50 pt-2">
                            {dish.ingredients.map((ing, iIdx) => {
                              const isResolved = ing.matchedId !== null;

                              return (
                                <div key={iIdx} className={`p-2 rounded-lg border transition-all text-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                                  isResolved 
                                    ? 'border-slate-150 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300' 
                                    : 'border-red-200/80 bg-red-50/20 text-red-700 dark:text-red-400 font-semibold'
                                }`}>
                                  
                                  {/* Ingredient label & quant */}
                                  <div className="flex items-center gap-2 min-w-0 flex-1">
                                    {isResolved ? (
                                      <Check className="h-4 w-4 text-emerald-500 shrink-0" />
                                    ) : (
                                      <AlertTriangle className="h-4 w-4 text-red-500 shrink-0" />
                                    )}
                                    <div className="flex flex-col min-w-0 leading-tight">
                                      <span className="font-bold truncate text-slate-800 dark:text-slate-200">
                                        {ing.name}
                                      </span>
                                      <span className="text-[10px] font-mono text-slate-500 mt-0.5">
                                        Qty: {isResolved ? ing.quantity : 0} {ing.unit} {!isResolved && `(Uploaded as: ${ing.originalQuantity})`}
                                      </span>
                                    </div>
                                  </div>

                                  {/* Action options for unresolved */}
                                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                                    {!isResolved ? (
                                      <>
                                        {/* Trigger Popup to Add Ingredient */}
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setNewIngPriceStr('150');
                                            setNewIngUnit(ing.unit || 'kg');
                                            setMissingIngPopup({
                                              unrecognizedName: ing.name,
                                              dishIndex: dIdx,
                                              ingIndex: iIdx
                                            });
                                          }}
                                          className="px-2.5 py-1 text-[10px] font-bold uppercase rounded bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer select-none"
                                        >
                                          + Add to DB
                                        </button>

                                        {/* Micro inline Dropdown selector to map to existing */}
                                        <SearchableIngredientSelect
                                          ingredients={ingredients}
                                          dishes={dishes}
                                          onSelect={(id, type) => handleMapToExistingInBulk(ing.name, id, type)}
                                        />

                                        {/* Remove item row */}
                                        <button
                                          type="button"
                                          onClick={() => handleRemoveIngFromBulkParsed(ing.name)}
                                          className="p-1 rounded text-slate-400 hover:text-slate-650 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                          title="Remove this ingredient description"
                                        >
                                          <X className="h-3.5 w-3.5" />
                                        </button>
                                      </>
                                    ) : (
                                      <span className="text-[10px] font-mono text-emerald-600 bg-emerald-500/10 px-1.5 py-0.5 rounded">
                                        Mapped
                                      </span>
                                    )}
                                  </div>

                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              {bulkErrorMsg && (
                <div className="p-3 bg-red-50 text-red-600 rounded-xl text-2xs font-mono font-bold flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {bulkErrorMsg}
                </div>
              )}

            </div>

            {/* Modal Footer Controls */}
            <div className="px-5 py-4 border-t border-slate-150 dark:border-slate-805 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIsBulkUploadOpen(false)}
                className="px-4 py-2 border border-slate-200 text-slate-600 rounded-lg text-xs font-semibold cursor-pointer hover:bg-slate-50"
              >
                Cancel
              </button>

              {!isBulkReviewActive ? (
                <button
                  type="button"
                  onClick={() => parseBulkInput(rawBulkInput)}
                  disabled={!rawBulkInput.trim()}
                  className={`px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold cursor-pointer shadow-sm select-none ${
                    !rawBulkInput.trim() ? 'opacity-50 cursor-not-allowed pointer-events-none' : ''
                  }`}
                >
                  Parse Recipes
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSaveBulkDishes}
                  disabled={
                    isBulkUploading || 
                    bulkParsedDishes.length === 0 || 
                    bulkParsedDishes.some(d => d.ingredients.some(ing => ing.matchedId === null))
                  }
                  className={`px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold cursor-pointer shadow-sm flex items-center gap-1 select-none ${
                    isBulkUploading || bulkParsedDishes.length === 0 || bulkParsedDishes.some(d => d.ingredients.some(ing => ing.matchedId === null))
                      ? 'opacity-50 cursor-not-allowed pointer-events-none'
                      : ''
                  }`}
                >
                  {isBulkUploading ? 'Uploading...' : 'Save & Compile Cooking Specs'}
                </button>
              )}
            </div>

          </div>
        </div>
      )}

      {/* 3. MISSING INGREDIENT QUICK ACTION POPUP */}
      {missingIngPopup && (
        <div className="fixed inset-0 z-100 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto animate-fadeIn text-slate-850">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full max-w-sm rounded-xl shadow-lg p-5 flex flex-col gap-4 animate-scaleUp">
            <div className="flex items-center justify-between border-b pb-2">
              <span className="text-xs sm:text-sm font-black text-slate-800 dark:text-slate-100 uppercase tracking-tight">
                Add Raw Ingredient
              </span>
              <button
                type="button"
                onClick={() => setMissingIngPopup(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-col gap-3 text-xs">
              <div className="flex flex-col gap-1">
                <span className="text-[10px] text-slate-405 font-bold uppercase tracking-wider font-mono">Ingredient Name:</span>
                <span className="p-2 border border-slate-150 bg-slate-100 dark:bg-slate-950 font-bold rounded text-slate-700 dark:text-slate-300">{missingIngPopup.unrecognizedName}</span>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] text-slate-405 font-bold uppercase tracking-wider font-mono">Price per Unit (INR):</label>
                <input
                  type="number"
                  value={newIngPriceStr}
                  onChange={(e) => setNewIngPriceStr(e.target.value)}
                  placeholder="e.g. 150"
                  className="p-2 border border-slate-200 dark:border-slate-850 bg-slate-100 dark:bg-slate-950 rounded text-slate-800 dark:text-slate-200 font-mono font-bold"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] text-slate-405 font-bold uppercase tracking-wider font-mono">Base Unit:</label>
                <select
                  value={newIngUnit}
                  onChange={(e) => setNewIngUnit(e.target.value)}
                  className="p-2 border border-slate-200 dark:border-slate-850 bg-slate-100 dark:bg-slate-950 rounded text-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  <option value="kg">kg</option>
                  <option value="g">g</option>
                  <option value="l">L</option>
                  <option value="ml">ml</option>
                  <option value="piece">pcs</option>
                  <option value="packet font-sans">packet</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t pt-3.5">
              <button
                type="button"
                onClick={() => setMissingIngPopup(null)}
                className="px-3 py-1.5 border border-transparent bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-xs select-none cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddNewIngredientToDbInBulk}
                className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-750 text-white rounded text-xs font-bold shadow-xs select-none cursor-pointer"
              >
                Add Ingredient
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
              {confirmConfig.iconType === 'clone' ? (
                <div className="p-2.5 rounded-full bg-indigo-50 dark:bg-indigo-950/30 text-indigo-500 shrink-0">
                  <Copy className="h-5 w-5" />
                </div>
              ) : (
                <div className="p-2.5 rounded-full bg-red-50 dark:bg-red-950/30 text-red-500 shrink-0">
                  <Trash2 className="h-5 w-5" />
                </div>
              )}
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
                className={`px-3.5 py-2 text-xs font-bold text-white rounded-lg transition-all shadow-md cursor-pointer ${
                  confirmConfig.iconType === 'clone'
                    ? 'bg-indigo-600 hover:bg-indigo-700'
                    : 'bg-red-500 hover:bg-red-650'
                }`}
              >
                {confirmConfig.confirmText || (confirmConfig.iconType === 'clone' ? 'Clone' : 'Delete')}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
