import { create } from 'zustand';
import { Food, FoodEntry, DailyLog, UserProfile, NutritionGoals, MealPlan, MealPlanItem } from '../types/nutrition';
import { storageService } from '../services/storage';
import { syncNow } from '../services/githubSync';
import { showToastSuccess, showToastError } from '../utils/toastUtils';
import { getTodayString, getDateOffset } from '../utils/dateHelpers';
import { generateId } from '../utils/idGenerator';
import { AI_CONFIG } from '../utils/constants';
import type { AIModelId } from '../utils/constants';

interface NutritionState {
  // Data
  foods: Food[];
  currentDayLog: DailyLog | null;
  userProfile: UserProfile | null;
  isLoading: boolean;
  mealPlan: MealPlan | null;
  loadMealPlan: () => Promise<void>;
  isPlanItemLogged: (item: MealPlanItem) => boolean;
  togglePlanItem: (item: MealPlanItem) => Promise<void>;
  logWholePlan: () => Promise<void>;
  savePlanFromDay: () => Promise<void>;
  
  // Current state
  selectedDate: string;
  
  // Services
  storageService: typeof storageService;
  
  // Actions
  initializeApp: () => Promise<void>;
  loadFoods: () => Promise<void>;
  loadDailyLog: (date: string) => Promise<void>;
  loadUserProfile: () => Promise<void>;
  
  // Food management
  addFood: (food: Omit<Food, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateFood: (foodId: string, updates: Partial<Food>) => Promise<void>;
  deleteFood: (foodId: string) => Promise<void>;
  searchFoods: (query: string) => Food[];
  toggleFavorite: (foodId: string) => Promise<void>;
  getFavorites: () => Food[];
  getRecentFoods: (limit?: number) => Promise<Food[]>;
  getFrequentFoods: (limit?: number) => Promise<Food[]>;
  
  // Food entry management
  addFoodEntry: (entry: Omit<FoodEntry, 'id'>) => Promise<void>;
  updateFoodEntry: (entryId: string, updates: Partial<FoodEntry>) => Promise<void>;
  deleteFoodEntry: (entryId: string) => Promise<void>;
  
  // User profile management
  createUserProfile: (profile: Omit<UserProfile, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateUserProfile: (updates: Partial<UserProfile>) => Promise<void>;
  updateNutritionGoals: (goals: NutritionGoals) => Promise<void>;
  
  // Date navigation
  setSelectedDate: (date: string) => Promise<void>;
  goToToday: () => Promise<void>;
  goToPreviousDay: () => Promise<void>;
  goToNextDay: () => Promise<void>;
  
  // AI API Key and Model management (OpenRouter)
  aiApiKey: string | null;
  aiModel: AIModelId;
  loadAIApiKey: () => Promise<void>;
  saveAIApiKey: (apiKey: string) => Promise<void>;
  deleteAIApiKey: () => Promise<void>;
  loadAIModel: () => Promise<void>;
  saveAIModel: (model: AIModelId) => Promise<void>;

  // Trends and analytics
  getHistoricalCalories: (days?: number) => Promise<Array<{ date: string; calories: number }>>;
  getWeeklyRunningAverage: (days?: number) => Promise<Array<{ date: string; average: number }>>;
}

export const useNutritionStore = create<NutritionState>((set, get) => ({
  // Initial state
  foods: [],
  currentDayLog: null,
  userProfile: null,
  isLoading: false,
  mealPlan: null,

  loadMealPlan: async () => {
    set({ mealPlan: await storageService.getMealPlan() });
  },

  isPlanItemLogged: (item) => {
    const { currentDayLog, selectedDate } = get();
    const prefix = `plan_${selectedDate}_${item.id}_`;
    return !!currentDayLog?.entries.some(e => e.id.startsWith(prefix));
  },

  // Checked items are entries with a plan_<date>_<itemId>_<nonce> id so unchecking removes exactly that entry
  togglePlanItem: async (item) => {
    try {
      const { selectedDate, foods, currentDayLog } = get();
      const prefix = `plan_${selectedDate}_${item.id}_`;
      const existing = currentDayLog?.entries.filter(e => e.id.startsWith(prefix)) || [];
      if (existing.length > 0) {
        for (const e of existing) await storageService.deleteFoodEntry(e.id, selectedDate);
      } else {
        const food = foods.find(f => f.id === item.foodId);
        if (!food) throw new Error('Food not found');
        await storageService.addFoodEntry(
          { id: `${prefix}${Date.now()}`, foodId: item.foodId, food, quantity: item.quantity, mealType: item.mealType, loggedAt: new Date() },
          selectedDate,
        );
      }
      await get().loadDailyLog(selectedDate);
    } catch (error) {
      console.error('Error toggling plan item:', error);
      showToastError('Could not update the plan item.');
    }
  },

  logWholePlan: async () => {
    const { mealPlan, isPlanItemLogged, togglePlanItem } = get();
    for (const item of mealPlan?.items || []) {
      if (!isPlanItemLogged(item)) await togglePlanItem(item);
    }
  },

  savePlanFromDay: async () => {
    const { currentDayLog } = get();
    if (!currentDayLog?.entries.length) return;
    const plan: MealPlan = {
      id: 'meal_plan',
      name: 'My plan',
      updatedAt: new Date().toISOString(),
      items: currentDayLog.entries.map(e => ({
        id: generateId(),
        foodId: e.foodId,
        quantity: e.quantity,
        mealType: e.mealType,
      })),
    };
    await storageService.saveMealPlan(plan);
    set({ mealPlan: plan });
    showToastSuccess('Saved today as your plan!');
  },
  selectedDate: getTodayString(),
  aiApiKey: null,
  aiModel: AI_CONFIG.DEFAULT_MODEL,
  
  // Services
  storageService,
  
  // Initialize app
  initializeApp: async () => {
    set({ isLoading: true });
    try {
      await syncNow(false).catch(e => console.warn('LogWell sync failed:', e?.message));
      await Promise.all([
        get().loadFoods(),
        get().loadUserProfile(),
        get().loadDailyLog(get().selectedDate),
        get().loadAIApiKey(),
        get().loadAIModel(),
        get().loadMealPlan(),
      ]);
    } catch (error) {
      console.error('Error initializing app:', error);
    } finally {
      set({ isLoading: false });
    }
  },
  
  // Load foods from storage
  loadFoods: async () => {
    try {
      const foods = await storageService.getFoods();
      set({ foods });
    } catch (error) {
      console.error('Error loading foods:', error);
    }
  },
  
  // Load daily log for specific date
  loadDailyLog: async (date: string) => {
    try {
      const dailyLog = await storageService.getDailyLog(date);
      set({ currentDayLog: dailyLog, selectedDate: date });
    } catch (error) {
      console.error('Error loading daily log:', error);
    }
  },
  
  // Load user profile
  loadUserProfile: async () => {
    try {
      const profile = await storageService.getUserProfile();
      set({ userProfile: profile });
    } catch (error) {
      console.error('Error loading user profile:', error);
    }
  },
  
  // Add new food
  addFood: async (foodData) => {
    try {
      const newFood: Food = {
        ...foodData,
        id: generateId(),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      
      await storageService.saveFood(newFood);
      set(state => ({ foods: [...state.foods, newFood] }));
      showToastSuccess('Food created successfully!');
    } catch (error) {
      console.error('Error adding food:', error);
      showToastError('Failed to create food. Please try again.');
      throw error;
    }
  },
  
  // Update existing food
  updateFood: async (foodId, updates) => {
    try {
      const { foods } = get();
      const foodIndex = foods.findIndex(f => f.id === foodId);
      if (foodIndex === -1) throw new Error('Food not found');
      
      const updatedFood = {
        ...foods[foodIndex],
        ...updates,
        updatedAt: new Date(),
      };
      
      await storageService.saveFood(updatedFood);
      
      const newFoods = [...foods];
      newFoods[foodIndex] = updatedFood;
      set({ foods: newFoods });
      showToastSuccess('Food updated successfully!');
    } catch (error) {
      console.error('Error updating food:', error);
      showToastError('Failed to update food. Please try again.');
      throw error;
    }
  },
  
  // Delete food
  deleteFood: async (foodId) => {
    try {
      await storageService.deleteFood(foodId);
      set(state => ({ foods: state.foods.filter(f => f.id !== foodId) }));
      showToastSuccess('Food deleted successfully!');
    } catch (error) {
      console.error('Error deleting food:', error);
      showToastError('Failed to delete food. Please try again.');
      throw error;
    }
  },
  
  // Search foods
  searchFoods: (query) => {
    const { foods } = get();
    if (!query.trim()) return foods;
    
    const lowercaseQuery = query.toLowerCase();
    return foods.filter(food =>
      food.name.toLowerCase().includes(lowercaseQuery) ||
      food.brand?.toLowerCase().includes(lowercaseQuery) ||
      food.category?.toLowerCase().includes(lowercaseQuery)
    );
  },
  
  // Toggle favorite status
  toggleFavorite: async (foodId: string) => {
    try {
      const { foods } = get();
      const food = foods.find(f => f.id === foodId);
      if (!food) throw new Error('Food not found');
      
      const newFavoriteStatus = !food.isFavorite;
      await storageService.updateFood(foodId, { isFavorite: newFavoriteStatus });
      await get().loadFoods();
      
      showToastSuccess(newFavoriteStatus ? 'Added to favorites!' : 'Removed from favorites');
    } catch (error) {
      console.error('Error toggling favorite:', error);
      showToastError('Failed to update favorite status');
    }
  },
  
  // Get favorite foods
  getFavorites: () => {
    const { foods } = get();
    return foods.filter(food => food.isFavorite);
  },
  
  // Get recently logged foods (based on daily logs)
  getRecentFoods: async (limit: number = 10) => {
    try {
      const { foods } = get();
      const allLogs = await storageService.getDailyLogs();
      
      // Get food IDs from recent entries, most recent first
      const recentFoodIds: string[] = [];
      const seenIds = new Set<string>();
      
      // Sort logs by date descending
      const sortedLogs = allLogs.sort((a, b) => 
        new Date(b.date).getTime() - new Date(a.date).getTime()
      );
      
      for (const log of sortedLogs) {
        // Sort entries by loggedAt descending
        const sortedEntries = [...log.entries].sort((a, b) =>
          new Date(b.loggedAt).getTime() - new Date(a.loggedAt).getTime()
        );
        
        for (const entry of sortedEntries) {
          if (!seenIds.has(entry.foodId)) {
            seenIds.add(entry.foodId);
            recentFoodIds.push(entry.foodId);
            if (recentFoodIds.length >= limit) break;
          }
        }
        if (recentFoodIds.length >= limit) break;
      }
      
      // Map to foods, filtering out any that no longer exist
      return recentFoodIds
        .map(id => foods.find(f => f.id === id))
        .filter((f): f is Food => f !== undefined);
    } catch (error) {
      console.error('Error getting recent foods:', error);
      return [];
    }
  },
  
  // Get frequently logged foods (most logged in last 30 days)
  getFrequentFoods: async (limit: number = 10) => {
    try {
      const { foods } = get();
      const allLogs = await storageService.getDailyLogs();
      
      // Only consider logs from last 30 days
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      
      const recentLogs = allLogs.filter(log => 
        new Date(log.date) >= thirtyDaysAgo
      );
      
      // Count occurrences of each food
      const foodCounts: Record<string, number> = {};
      
      for (const log of recentLogs) {
        for (const entry of log.entries) {
          foodCounts[entry.foodId] = (foodCounts[entry.foodId] || 0) + 1;
        }
      }
      
      // Sort by count descending
      const sortedFoodIds = Object.entries(foodCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([id]) => id);
      
      // Map to foods
      return sortedFoodIds
        .map(id => foods.find(f => f.id === id))
        .filter((f): f is Food => f !== undefined);
    } catch (error) {
      console.error('Error getting frequent foods:', error);
      return [];
    }
  },
  
  // Add food entry
  addFoodEntry: async (entryData) => {
    try {
      const { selectedDate, foods } = get();
      const food = foods.find(f => f.id === entryData.foodId);
      
      if (!food) throw new Error('Food not found');
      
      const newEntry: FoodEntry = {
        ...entryData,
        id: generateId(),
        food,
        loggedAt: entryData.loggedAt || new Date(),
      };
      
      await storageService.addFoodEntry(newEntry, selectedDate);
      await get().loadDailyLog(selectedDate); // Refresh the daily log
      showToastSuccess('Food entry added successfully!');
    } catch (error) {
      console.error('Error adding food entry:', error);
      showToastError('Failed to add food entry. Please try again.');
      throw error;
    }
  },
  
  // Update food entry
  updateFoodEntry: async (entryId, updates) => {
    try {
      const { selectedDate } = get();
      await storageService.updateFoodEntry(entryId, updates, selectedDate);
      await get().loadDailyLog(selectedDate); // Refresh the daily log
      showToastSuccess('Food entry updated successfully!');
    } catch (error) {
      console.error('Error updating food entry:', error);
      showToastError('Failed to update food entry. Please try again.');
      throw error;
    }
  },
  
  // Delete food entry
  deleteFoodEntry: async (entryId) => {
    try {
      const { selectedDate } = get();
      await storageService.deleteFoodEntry(entryId, selectedDate);
      await get().loadDailyLog(selectedDate); // Refresh the daily log
      // Note: Success toast handled by UI with undo capability
    } catch (error) {
      console.error('Error deleting food entry:', error);
      showToastError('Failed to delete food entry. Please try again.');
      throw error;
    }
  },
  
  // Create user profile
  createUserProfile: async (profileData) => {
    try {
      const newProfile: UserProfile = {
        ...profileData,
        id: generateId(),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      
      await storageService.saveUserProfile(newProfile);
      set({ userProfile: newProfile });
    } catch (error) {
      console.error('Error creating user profile:', error);
      throw error;
    }
  },
  
  // Update user profile
  updateUserProfile: async (updates) => {
    try {
      const { userProfile } = get();
      if (!userProfile) throw new Error('No user profile found');
      
      const updatedProfile = {
        ...userProfile,
        ...updates,
        updatedAt: new Date(),
      };
      
      await storageService.saveUserProfile(updatedProfile);
      set({ userProfile: updatedProfile });
    } catch (error) {
      console.error('Error updating user profile:', error);
      throw error;
    }
  },
  
  // Update nutrition goals
  updateNutritionGoals: async (goals) => {
    try {
      await get().updateUserProfile({ goals });
    } catch (error) {
      console.error('Error updating nutrition goals:', error);
      throw error;
    }
  },
  
  // Date navigation
  setSelectedDate: async (date) => {
    set({ selectedDate: date });
    await get().loadDailyLog(date);
  },
  
  goToToday: async () => {
    const today = getTodayString();
    await get().setSelectedDate(today);
  },
  
  goToPreviousDay: async () => {
    const { selectedDate } = get();
    const previousDay = getDateOffset(selectedDate, -1);
    await get().setSelectedDate(previousDay);
  },
  
  goToNextDay: async () => {
    const { selectedDate } = get();
    const nextDay = getDateOffset(selectedDate, 1);
    await get().setSelectedDate(nextDay);
  },
  
  // AI API Key and Model management (OpenRouter)
  loadAIApiKey: async () => {
    try {
      const apiKey = await storageService.getAIApiKey();
      set({ aiApiKey: apiKey });
    } catch (error) {
      console.error('Error loading AI API key:', error);
    }
  },
  
  saveAIApiKey: async (apiKey: string) => {
    try {
      await storageService.saveAIApiKey(apiKey);
      set({ aiApiKey: apiKey });
    } catch (error) {
      console.error('Error saving AI API key:', error);
      throw error;
    }
  },
  
  deleteAIApiKey: async () => {
    try {
      await storageService.deleteAIApiKey();
      set({ aiApiKey: null });
    } catch (error) {
      console.error('Error deleting AI API key:', error);
      throw error;
    }
  },

  loadAIModel: async () => {
    try {
      const model = await storageService.getAIModel();
      set({ aiModel: model });
    } catch (error) {
      console.error('Error loading AI model:', error);
    }
  },

  saveAIModel: async (model: AIModelId) => {
    try {
      await storageService.saveAIModel(model);
      set({ aiModel: model });
    } catch (error) {
      console.error('Error saving AI model:', error);
      throw error;
    }
  },

  // Trends and analytics
  getHistoricalCalories: async (days: number = 30) => {
    try {
      const allLogs = await storageService.getDailyLogs();
      const endDate = new Date();
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);
      
      const historicalData = [];
      for (let i = 0; i < days; i++) {
        const date = new Date(startDate);
        date.setDate(date.getDate() + i);
        const dateString = date.toISOString().split('T')[0];
        
        const log = allLogs.find(l => l.date === dateString);
        historicalData.push({
          date: dateString,
          calories: log?.totalNutrition.calories || 0,
        });
      }
      
      return historicalData;
    } catch (error) {
      console.error('Error getting historical calories:', error);
      return [];
    }
  },

  getWeeklyRunningAverage: async (days: number = 30) => {
    try {
      const historicalData = await get().getHistoricalCalories(days);
      const weeklyAverages = [];
      
      for (let i = 6; i < historicalData.length; i++) {
        const weekData = historicalData.slice(i - 6, i + 1);
        
        // Only include days with actual food entries (calories > 0)
        const daysWithData = weekData.filter(day => day.calories > 0);
        
        // Only calculate average if we have at least 3 days of data in the week
        if (daysWithData.length >= 3) {
          const weekTotal = daysWithData.reduce((sum: number, day: { date: string; calories: number }) => sum + day.calories, 0);
          const weekAverage = weekTotal / daysWithData.length;
          
          weeklyAverages.push({
            date: historicalData[i].date,
            average: weekAverage,
          });
        }
      }
      
      return weeklyAverages;
    } catch (error) {
      console.error('Error calculating weekly running average:', error);
      return [];
    }
  },
}));