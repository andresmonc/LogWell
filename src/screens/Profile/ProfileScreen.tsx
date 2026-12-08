import React, { useEffect, useState } from 'react';
import { View, ScrollView, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { 
  Card, 
  Title, 
  Text, 
  Button, 
  List,
  useTheme,
  TextInput,
  SegmentedButtons,
  Surface,
  Chip,
  Menu,
  Divider,
} from 'react-native-paper';
import { useNutritionStore } from '../../stores/nutritionStore';
import type { ProfileScreenProps } from '../../types/navigation';
import type { ActivityLevel, NutritionGoals, FitnessGoal, WeightLossRate } from '../../types/nutrition';
import { FormModal } from '../../components';
import { useFormModal } from '../../hooks/useFormModal';
import { calculateBMR, calculateTDEE, calculateGoalsFromTDEE, getWeightLossRateDescription } from '../../utils/nutritionCalculators';
import { AI_MODELS } from '../../utils/constants';
import type { AIModelId } from '../../utils/constants';

import { showError, showMultiOptionAlert, showConfirmation } from '../../utils/alertUtils';
import { showSuccess } from '../../utils/errorHandler';
import { sharedStyles } from '../../utils/sharedStyles';
import { 
  cmToInches, 
  inchesToCm, 
  kgToLbs, 
  lbsToKg, 
  inchesToFeetInches, 
  feetInchesToInches,
  formatHeight,
  formatWeight,
  type UnitSystem
} from '../../utils/unitConversions';
import { getSyncConfig, saveSyncConfig, syncNow } from '../../services/githubSync';
import { hasCompleteProfile, hasBasicProfile, areGoalsPersonalized, isMinimalProfile } from '../../utils/profileHelpers';

function ProfileScreen({ navigation }: ProfileScreenProps<'ProfileHome'>) {
  const theme = useTheme();
  
  const { 
    userProfile, 
    createUserProfile, 
    updateUserProfile, 
    updateNutritionGoals,
    initializeApp,
    storageService,
    aiApiKey,
    aiModel,
    saveAIApiKey,
    deleteAIApiKey,
    saveAIModel
  } = useNutritionStore();
  
  const goalsModal = useFormModal();
  const profileModal = useFormModal();
  const apiKeyModal = useFormModal();
  const syncModal = useFormModal();
  const [syncRepo, setSyncRepo] = useState('');
  const [syncToken, setSyncToken] = useState('');
  const [syncConfigured, setSyncConfigured] = useState(false);
  const tdeeModal = useFormModal();
  const weightLossModal = useFormModal();
  
  // Goals form state
  const [goalCalories, setGoalCalories] = useState('');
  const [goalProtein, setGoalProtein] = useState('');
  const [goalCarbs, setGoalCarbs] = useState('');
  const [goalFat, setGoalFat] = useState('');
  
  // Profile form state
  const [profileName, setProfileName] = useState('');
  const [profileAge, setProfileAge] = useState('');
  const [profileHeight, setProfileHeight] = useState('');
  const [profileWeight, setProfileWeight] = useState('');
  const [profileHeightFeet, setProfileHeightFeet] = useState('');
  const [profileHeightInches, setProfileHeightInches] = useState('');
  const [profileGender, setProfileGender] = useState<'male' | 'female' | undefined>(undefined);
  const [profileActivity, setProfileActivity] = useState<ActivityLevel>('moderately-active');
  const [unitSystem, setUnitSystem] = useState<UnitSystem>('imperial');
  
  // Weight loss rate state
  const [selectedWeightLossRate, setSelectedWeightLossRate] = useState<WeightLossRate>(1);
  
  // API Key form state
  const [apiKeyInput, setApiKeyInput] = useState('');
  
  // Model selector state
  const [modelMenuVisible, setModelMenuVisible] = useState(false);

  useEffect(() => {
    initializeApp();
    getSyncConfig().then(cfg => setSyncConfigured(!!cfg?.repo));
  }, []);

  useEffect(() => {
    if (userProfile) {
      // Populate goals form
      setGoalCalories(userProfile.goals.calories.toString());
      setGoalProtein(userProfile.goals.protein.toString());
      setGoalCarbs(userProfile.goals.carbs.toString());
      setGoalFat(userProfile.goals.fat.toString());
      
      // Set unit system preference (default to imperial)
      const preferredUnit = userProfile.unitSystem || 'imperial';
      setUnitSystem(preferredUnit);
      
      // Populate profile form
      setProfileName(userProfile.name || '');
      setProfileAge(userProfile.age?.toString() || '');
      
      // Convert stored metric values to display units
      if (userProfile.height) {
        if (preferredUnit === 'imperial') {
          const totalInches = cmToInches(userProfile.height);
          const { feet, inches } = inchesToFeetInches(totalInches);
          setProfileHeightFeet(feet.toString());
          setProfileHeightInches(inches.toString());
          setProfileHeight('');
        } else {
          setProfileHeight(userProfile.height.toString());
          setProfileHeightFeet('');
          setProfileHeightInches('');
        }
      } else {
        setProfileHeight('');
        setProfileHeightFeet('');
        setProfileHeightInches('');
      }
      
      if (userProfile.weight) {
        if (preferredUnit === 'imperial') {
          setProfileWeight(Math.round(kgToLbs(userProfile.weight)).toString());
        } else {
          setProfileWeight(userProfile.weight.toString());
        }
      } else {
        setProfileWeight('');
      }
      
      setProfileGender(userProfile.gender);
      setProfileActivity(userProfile.activityLevel || 'moderately-active');
    } else {
      // Default to imperial for new users
      setUnitSystem('imperial');
    }
  }, [userProfile]);

  const handleUpdateGoals = async () => {
    try {
      // Require at least basic profile info before setting goals
      if (!userProfile && !hasBasicProfile(userProfile)) {
        showError('Please create your profile first before setting goals. This helps us provide personalized recommendations.');
        goalsModal.close();
        profileModal.open();
        return;
      }

      const goals: NutritionGoals = {
        calories: parseFloat(goalCalories) || 2000,
        protein: parseFloat(goalProtein) || 150,
        carbs: parseFloat(goalCarbs) || 250,
        fat: parseFloat(goalFat) || 67,
      };

      if (userProfile) {
        await updateUserProfile({ 
          goals,
          goalsSource: 'manual' as const
        });
      } else {
        await createUserProfile({
          goals,
          goalsSource: 'manual' as const,
          name: 'User',
        });
      }

      goalsModal.close();
      showSuccess('Nutrition goals updated successfully!');
    } catch (error) {
      showError('Failed to update goals. Please try again.');
    }
  };

  const handleUpdateProfile = async () => {
    try {
      const age = parseFloat(profileAge);
      
      // Convert height to cm (stored internally)
      let height: number | undefined;
      if (unitSystem === 'imperial') {
        const feet = parseFloat(profileHeightFeet) || 0;
        const inches = parseFloat(profileHeightInches) || 0;
        if (feet > 0 || inches > 0) {
          const totalInches = feetInchesToInches(feet, inches);
          height = inchesToCm(totalInches);
        }
      } else {
        const heightCm = parseFloat(profileHeight);
        height = heightCm || undefined;
      }
      
      // Convert weight to kg (stored internally)
      let weight: number | undefined;
      if (unitSystem === 'imperial') {
        const weightLbs = parseFloat(profileWeight);
        if (weightLbs) {
          weight = lbsToKg(weightLbs);
        }
      } else {
        const weightKg = parseFloat(profileWeight);
        weight = weightKg || undefined;
      }
      
      const profileData = {
        name: profileName.trim() || undefined,
        age: age || undefined,
        height: height,
        weight: weight,
        gender: profileGender,
        activityLevel: profileActivity,
        unitSystem: unitSystem,
      };

      // Calculate goals from TDEE if we have all required data
      let goals: NutritionGoals | undefined;
      let goalsSource: 'default' | 'manual' | 'calculated' = 'default';
      
      const hadCompleteProfile = userProfile ? hasCompleteProfile(userProfile) : false;
      const nowHasCompleteProfile = !!(age && height && weight && profileGender && profileActivity);
      
      if (nowHasCompleteProfile) {
        // TypeScript guard: we know these are defined because of nowHasCompleteProfile check
        const validAge = age!;
        const validHeight = height!;
        const validWeight = weight!;
        const validGender = profileGender!;
        
        const bmr = Math.round(calculateBMR(validWeight, validHeight, validAge, validGender));
        const tdee = Math.round(calculateTDEE(bmr, profileActivity));
        goals = calculateGoalsFromTDEE(tdee, 'balanced', 'maintenance');
        goalsSource = 'calculated';
      }

      if (userProfile) {
        const updatedProfile: any = {
          ...profileData,
        };

        // If we just completed the profile and user doesn't have personalized goals, offer to calculate
        if (nowHasCompleteProfile && !hadCompleteProfile) {
          const currentGoalsSource = userProfile.goalsSource || 'default';
          
          // If goals are defaults or minimal, automatically update with calculated goals
          if (currentGoalsSource === 'default' || isMinimalProfile(userProfile)) {
            updatedProfile.goals = goals;
            updatedProfile.goalsSource = 'calculated';
          } else {
            // If they have manual goals, ask if they want to recalculate
            if (age && height && weight && profileGender && profileActivity) {
              const bmr = Math.round(calculateBMR(weight, height, age, profileGender));
              const tdee = Math.round(calculateTDEE(bmr, profileActivity));
              profileModal.close();
              showConfirmation({
                title: 'Recalculate Goals?',
                message: `We can calculate personalized goals based on your profile (TDEE: ${tdee} cal/day). Would you like to update your goals?`,
                confirmText: 'Update Goals',
                cancelText: 'Keep Current',
                onConfirm: async () => {
                  await updateUserProfile({
                    ...profileData,
                    goals: goals!,
                    goalsSource: 'calculated',
                  });
                  showSuccess('Goals updated based on your profile!');
                },
                onCancel: async () => {
                  await updateUserProfile(profileData);
                },
              });
              return;
            }
          }
        } else if (goals && (!userProfile.goalsSource || userProfile.goalsSource === 'default')) {
          // If we have calculated goals and current goals are defaults, update them
          updatedProfile.goals = goals;
          updatedProfile.goalsSource = 'calculated';
        }

        await updateUserProfile(updatedProfile);
      } else {
        // New profile - use calculated goals if available, otherwise defaults
        await createUserProfile({
          ...profileData,
          goals: goals || {
            calories: 2000,
            protein: 150,
            carbs: 250,
            fat: 67,
          },
          goalsSource: goals ? 'calculated' : 'default',
        });
      }

      profileModal.close();
      showSuccess('Profile updated successfully!');
    } catch (error) {
      showError('Failed to update profile. Please try again.');
    }
  };

  const getBMR = (): number | null => {
    if (!userProfile?.age || !userProfile?.height || !userProfile?.weight || !userProfile?.gender) {
      return null;
    }

    const { age, height, weight, gender } = userProfile;
    
    return Math.round(calculateBMR(weight, height, age, gender));
  };

  const getTDEE = (): number | null => {
    const bmr = getBMR();
    if (!bmr || !userProfile?.activityLevel) return null;

    return Math.round(calculateTDEE(bmr, userProfile.activityLevel));
  };

  const handleCalculateGoalsFromTDEE = async (goalType: FitnessGoal = 'maintenance', weightLossRate: WeightLossRate = 1) => {
    try {
      const bmr = getBMR();
      if (!bmr || !userProfile?.activityLevel) {
        showError('Please complete your profile (age, height, weight, gender, activity level) to calculate goals from TDEE.');
        return;
      }

      const tdee = getTDEE();
      if (!tdee) {
        showError('Unable to calculate TDEE. Please check your profile information.');
        return;
      }

      const calculatedGoals = calculateGoalsFromTDEE(tdee, 'balanced', goalType, weightLossRate);
      
      // Format goal type name for display
      const goalTypeName = goalType === 'body-recomposition' 
        ? 'body recomposition' 
        : goalType.replace('-', ' ');
      
      if (userProfile) {
        await updateUserProfile({ 
          goals: calculatedGoals,
          goalsSource: 'calculated' as const,
          fitnessGoal: goalType,
          weightLossRate: goalType === 'weight-loss' ? weightLossRate : undefined,
        });
        showSuccess(`Goals updated based on TDEE (${tdee} cal/day) for ${goalTypeName}!`);
      } else {
        await createUserProfile({
          name: 'User',
          goals: calculatedGoals,
          goalsSource: 'calculated' as const,
          fitnessGoal: goalType,
          weightLossRate: goalType === 'weight-loss' ? weightLossRate : undefined,
        });
        showSuccess(`Profile created with goals based on TDEE (${tdee} cal/day) for ${goalTypeName}!`);
      }
    } catch (error) {
      showError('Failed to calculate goals. Please try again.');
    }
  };

  const handleClearData = () => {
    showMultiOptionAlert({
      title: 'Clear All Data',
      message: 'This will permanently delete all your food logs, foods, and profile data. This action cannot be undone.',
      options: [
        { text: 'Cancel', style: 'cancel', onPress: () => {} },
        {
          text: 'Clear All Data',
          style: 'destructive',
          onPress: async () => {
            try {
              await useNutritionStore.getState().storageService.clearAllData();
              await initializeApp();
              showSuccess('All data has been cleared.');
            } catch (error) {
              showError('Failed to clear data. Please try again.');
            }
          },
        },
      ]
    });
  };

  const handleOpenApiKeyModal = () => {
    setApiKeyInput(aiApiKey || '');
    apiKeyModal.open();
  };

  const handleOpenSyncModal = async () => {
    const cfg = await getSyncConfig();
    setSyncRepo(cfg?.repo || '');
    setSyncToken(cfg?.token || '');
    syncModal.open();
  };

  const handleSaveSync = async () => {
    try {
      if (!syncRepo.trim() || !syncToken.trim()) {
        await saveSyncConfig(null);
        setSyncConfigured(false);
        showSuccess('GitHub sync turned off.');
        syncModal.close();
        return;
      }
      await saveSyncConfig({ repo: syncRepo.trim(), token: syncToken.trim() });
      await syncNow();
      await initializeApp();
      setSyncConfigured(true);
      showSuccess('Synced with GitHub!');
      syncModal.close();
    } catch (error: any) {
      showError(`Sync failed: ${error?.message || 'check the repo and token'}`);
    }
  };

  const handleSaveApiKey = async () => {
    try {
      if (apiKeyInput.trim()) {
        await saveAIApiKey(apiKeyInput.trim());
        showSuccess('OpenRouter API key saved successfully!');
      } else {
        await deleteAIApiKey();
        showSuccess('OpenRouter API key removed successfully!');
      }
      apiKeyModal.close();
    } catch (error) {
      showError('Failed to save API key. Please try again.');
    }
  };

  const handleSelectModel = async (modelId: AIModelId) => {
    try {
      await saveAIModel(modelId);
      setModelMenuVisible(false);
      showSuccess('AI model updated!');
    } catch (error) {
      showError('Failed to update model. Please try again.');
    }
  };

  const getSelectedModelName = () => {
    const model = AI_MODELS.find(m => m.id === aiModel);
    if (!model) return 'GPT-4o Mini';
    const isFree = model.id.includes(':free');
    return `${model.name}${isFree ? ' (Free)' : ''}`;
  };

  const bmr = getBMR();
  const tdee = getTDEE();

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <ScrollView style={styles.scrollView}>
        {/* Profile Info */}
        <Card style={styles.card}>
          <Card.Content>
            <Title>Profile Information</Title>
            {userProfile ? (
              <View style={styles.profileInfo}>
                <View style={styles.infoRow}>
                  <Text variant="bodyMedium" style={styles.infoLabel}>Name</Text>
                  <Text variant="bodyLarge" style={styles.infoValue}>{userProfile.name || 'Not set'}</Text>
                </View>
                {userProfile.age && (
                  <View style={styles.infoRow}>
                    <Text variant="bodyMedium" style={styles.infoLabel}>Age</Text>
                    <Text variant="bodyLarge" style={styles.infoValue}>{userProfile.age} years</Text>
                  </View>
                )}
                {userProfile.height && (
                  <View style={styles.infoRow}>
                    <Text variant="bodyMedium" style={styles.infoLabel}>Height</Text>
                    <Text variant="bodyLarge" style={styles.infoValue}>{formatHeight(userProfile.height, userProfile.unitSystem || 'imperial')}</Text>
                  </View>
                )}
                {userProfile.weight && (
                  <View style={styles.infoRow}>
                    <Text variant="bodyMedium" style={styles.infoLabel}>Weight</Text>
                    <Text variant="bodyLarge" style={styles.infoValue}>{formatWeight(userProfile.weight, userProfile.unitSystem || 'imperial')}</Text>
                  </View>
                )}
                {userProfile.gender && (
                  <View style={styles.infoRow}>
                    <Text variant="bodyMedium" style={styles.infoLabel}>Gender</Text>
                    <Text variant="bodyLarge" style={styles.infoValue}>{userProfile.gender.charAt(0).toUpperCase() + userProfile.gender.slice(1)}</Text>
                  </View>
                )}
                {userProfile.activityLevel && (
                  <View style={styles.infoRow}>
                    <Text variant="bodyMedium" style={styles.infoLabel}>Activity</Text>
                    <Text variant="bodyLarge" style={styles.infoValue} numberOfLines={2}>{userProfile.activityLevel.replace('-', ' ').replace(/\b\w/g, l => l.toUpperCase())}</Text>
                  </View>
                )}
              </View>
            ) : (
              <View>
                <Text variant="bodyMedium" style={styles.emptyText}>
                  No profile information set
                </Text>
                <Text variant="bodySmall" style={[styles.emptyText, { marginTop: 8, fontStyle: 'italic' }]}>
                  Set up your profile to get personalized nutrition goals based on your age, height, weight, and activity level.
                </Text>
              </View>
            )}
            <Button 
              mode="outlined" 
              onPress={profileModal.open}
              style={styles.button}
              icon="account-edit"
            >
              {userProfile ? 'Edit Profile' : 'Create Profile'}
            </Button>
          </Card.Content>
        </Card>

        {/* Nutrition Goals */}
        <Card style={styles.card}>
          <Card.Content>
            <Title>Nutrition Goals</Title>
            {userProfile?.goals ? (
              <>
                {!areGoalsPersonalized(userProfile) && (
                  <Text variant="bodySmall" style={[styles.warningText, { color: theme.colors.error }]}>
                    ⚠️ Using default goals. Set up your profile to get personalized recommendations.
                  </Text>
                )}
                {userProfile.goalsSource === 'calculated' && (
                  <Text variant="bodySmall" style={[styles.infoText, { color: theme.colors.primary }]}>
                    ✓ Goals calculated from your profile
                  </Text>
                )}
                {/* Fitness Goal Display */}
                {userProfile.fitnessGoal && (
                  <View style={[styles.fitnessGoalBadge, { backgroundColor: theme.colors.secondaryContainer }]}>
                    <Text variant="labelMedium" style={{ color: theme.colors.onSecondaryContainer }}>
                      🎯 {userProfile.fitnessGoal === 'weight-loss' ? 'Weight Loss' : 
                         userProfile.fitnessGoal === 'weight-gain' ? 'Weight Gain' :
                         userProfile.fitnessGoal === 'body-recomposition' ? 'Body Recomposition' : 'Maintenance'}
                      {userProfile.fitnessGoal === 'weight-loss' && userProfile.weightLossRate && (
                        <Text> • {userProfile.weightLossRate} lb/week</Text>
                      )}
                    </Text>
                  </View>
                )}
                <View style={styles.goalsInfo}>
                  <View style={styles.infoRow}>
                    <Text variant="bodyMedium" style={styles.infoLabel}>Calories</Text>
                    <Text variant="bodyLarge" style={styles.infoValue}>
                      <Text style={styles.infoValueBold}>{userProfile.goals.calories}</Text>
                      <Text style={styles.infoUnit}> cal/day</Text>
                    </Text>
                  </View>
                  <View style={styles.infoRow}>
                    <Text variant="bodyMedium" style={styles.infoLabel}>Protein</Text>
                    <Text variant="bodyLarge" style={styles.infoValue}>
                      <Text style={styles.infoValueBold}>{userProfile.goals.protein}</Text>
                      <Text style={styles.infoUnit}>g/day</Text>
                    </Text>
                  </View>
                  <View style={styles.infoRow}>
                    <Text variant="bodyMedium" style={styles.infoLabel}>Carbs</Text>
                    <Text variant="bodyLarge" style={styles.infoValue}>
                      <Text style={styles.infoValueBold}>{userProfile.goals.carbs}</Text>
                      <Text style={styles.infoUnit}>g/day</Text>
                    </Text>
                  </View>
                  <View style={styles.infoRow}>
                    <Text variant="bodyMedium" style={styles.infoLabel}>Fat</Text>
                    <Text variant="bodyLarge" style={styles.infoValue}>
                      <Text style={styles.infoValueBold}>{userProfile.goals.fat}</Text>
                      <Text style={styles.infoUnit}>g/day</Text>
                    </Text>
                  </View>
                </View>
              </>
            ) : (
              <View>
                <Text variant="bodyMedium" style={styles.emptyText}>
                  No nutrition goals set
                </Text>
                {!userProfile && (
                  <Text variant="bodySmall" style={[styles.emptyText, { marginTop: 8 }]}>
                    Create your profile first to get personalized goal recommendations.
                  </Text>
                )}
              </View>
            )}
            <View style={styles.goalButtons}>
              <Button 
                mode="outlined" 
                onPress={goalsModal.open}
                style={[styles.button, styles.buttonFlex]}
                icon="target"
              >
                {userProfile?.goals ? 'Update' : 'Set Goals'}
              </Button>
              {tdee && (
                <Button 
                  mode="contained" 
                  onPress={tdeeModal.open}
                  style={[styles.button, styles.buttonFlex]}
                  icon="calculator"
                >
                  Use TDEE
                </Button>
              )}
            </View>
          </Card.Content>
        </Card>

        {/* Health Metrics */}
        {bmr && (
          <Card style={styles.card}>
            <Card.Content>
              <Title>Health Metrics</Title>
              <View style={styles.metricsInfo}>
                <View style={styles.infoRow}>
                  <Text variant="bodyMedium" style={styles.infoLabel}>BMR</Text>
                  <View>
                    <Text variant="bodyLarge" style={styles.infoValue}>
                      <Text style={styles.infoValueBold}>{bmr}</Text>
                      <Text style={styles.infoUnit}> cal/day</Text>
                    </Text>
                    <Text variant="bodySmall" style={styles.metricSubtext}>Base Metabolic Rate</Text>
                  </View>
                </View>
                {tdee && (
                  <View style={styles.infoRow}>
                    <Text variant="bodyMedium" style={styles.infoLabel}>TDEE</Text>
                    <View>
                      <Text variant="bodyLarge" style={styles.infoValue}>
                        <Text style={styles.infoValueBold}>{tdee}</Text>
                        <Text style={styles.infoUnit}> cal/day</Text>
                      </Text>
                      <Text variant="bodySmall" style={styles.metricSubtext}>Total Daily Energy</Text>
                    </View>
                  </View>
                )}
                <Text variant="bodySmall" style={styles.metricNote}>
                  💡 BMR calculated using Mifflin-St Jeor equation
                </Text>
              </View>
            </Card.Content>
          </Card>
        )}

        {/* Settings */}
        <Card style={styles.card}>
          <Card.Content>
            <Title>Settings</Title>
            
            {/* AI Settings Section */}
            <Text variant="labelMedium" style={styles.settingsSectionLabel}>AI Analysis</Text>
            <List.Item
              title="OpenRouter API Key"
              description={aiApiKey ? "API key configured" : "Configure your API key for AI features"}
              left={(props) => <List.Icon {...props} icon="key" />}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={handleOpenApiKeyModal}
            />
            <Text variant="labelMedium" style={styles.settingsSectionLabel}>Sync</Text>
            <List.Item
              title="GitHub Sync"
              description={syncConfigured ? "Syncing your log to GitHub" : "Back up and share your log through a private repo"}
              left={(props) => <List.Icon {...props} icon="github" />}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={handleOpenSyncModal}
            />
            <Menu
              visible={modelMenuVisible}
              onDismiss={() => setModelMenuVisible(false)}
              anchor={
                <List.Item
                  title="AI Model"
                  description={getSelectedModelName()}
                  left={(props) => <List.Icon {...props} icon="robot" />}
                  right={(props) => <List.Icon {...props} icon="chevron-down" />}
                  onPress={() => setModelMenuVisible(true)}
                />
              }
            >
              {AI_MODELS.map((model, index) => {
                const isFreeModel = model.id.includes(':free') || model.id === 'openrouter/auto:free';
                const isAutoModel = model.id.startsWith('openrouter/');
                return (
                  <Menu.Item
                    key={model.id}
                    onPress={() => handleSelectModel(model.id)}
                    title={`${model.name}${isFreeModel ? ' 🆓' : ''}${isAutoModel && !isFreeModel ? ' ✨' : ''}`}
                    leadingIcon={aiModel === model.id ? "check" : undefined}
                  />
                );
              })}
            </Menu>
            <List.Item
              title="Get OpenRouter API Key"
              description="Sign up for OpenRouter to use AI features"
              left={(props) => <List.Icon {...props} icon="open-in-new" />}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => Linking.openURL('https://openrouter.ai/keys')}
            />
            
            <Divider style={styles.settingsDivider} />
            
            {/* General Settings */}
            <Text variant="labelMedium" style={styles.settingsSectionLabel}>General</Text>
            <List.Item
              title="About LogWell"
              description="Learn more about the app"
              left={(props) => <List.Icon {...props} icon="information" />}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => showSuccess('LogWell is a local-only nutrition tracking app that keeps your data private and secure on your device.', 6000)}
            />
            <List.Item
              title="Export Data"
              description="Export your nutrition data"
              left={(props) => <List.Icon {...props} icon="export" />}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => showSuccess('Data export feature will be available soon!', 4000)}
            />
            <List.Item
              title="Clear All Data"
              description="Reset the app and clear all data"
              left={(props) => <List.Icon {...props} icon="delete-forever" />}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={handleClearData}
            />
          </Card.Content>
        </Card>
      </ScrollView>

      {/* Goals Modal */}
      <FormModal
        visible={goalsModal.visible}
        onDismiss={goalsModal.close}
        title="Nutrition Goals"
        onSubmit={handleUpdateGoals}
        submitLabel="Save Goals"
      >
        <TextInput
          label="Daily Calories"
          value={goalCalories}
          onChangeText={setGoalCalories}
          style={sharedStyles.input}
          mode="outlined"
          keyboardType="numeric"
        />
        
        <TextInput
          label="Daily Protein (g)"
          value={goalProtein}
          onChangeText={setGoalProtein}
          style={sharedStyles.input}
          mode="outlined"
          keyboardType="decimal-pad"
        />
        
        <TextInput
          label="Daily Carbs (g)"
          value={goalCarbs}
          onChangeText={setGoalCarbs}
          style={sharedStyles.input}
          mode="outlined"
          keyboardType="decimal-pad"
        />
        
        <TextInput
          label="Daily Fat (g)"
          value={goalFat}
          onChangeText={setGoalFat}
          style={sharedStyles.input}
          mode="outlined"
          keyboardType="decimal-pad"
        />
      </FormModal>

      {/* Profile Modal */}
      <FormModal
        visible={profileModal.visible}
        onDismiss={profileModal.close}
        title="Profile Information"
        onSubmit={handleUpdateProfile}
        submitLabel="Save Profile"
      >
        <TextInput
          label="Name"
          value={profileName}
          onChangeText={setProfileName}
          style={sharedStyles.input}
          mode="outlined"
        />
        
        <TextInput
          label="Age"
          value={profileAge}
          onChangeText={setProfileAge}
          style={sharedStyles.input}
          mode="outlined"
          keyboardType="numeric"
        />
        
        <Text variant="titleSmall" style={sharedStyles.sectionLabel}>
          Units
        </Text>
        <SegmentedButtons
          value={unitSystem}
          onValueChange={(value) => {
            const newUnit = value as UnitSystem;
            setUnitSystem(newUnit);
            
            // Convert existing values when switching units
            if (userProfile?.height) {
              if (newUnit === 'imperial') {
                const totalInches = cmToInches(userProfile.height);
                const { feet, inches } = inchesToFeetInches(totalInches);
                setProfileHeightFeet(feet.toString());
                setProfileHeightInches(inches.toString());
                setProfileHeight('');
              } else {
                setProfileHeight(userProfile.height.toString());
                setProfileHeightFeet('');
                setProfileHeightInches('');
              }
            }
            
            if (userProfile?.weight) {
              if (newUnit === 'imperial') {
                setProfileWeight(Math.round(kgToLbs(userProfile.weight)).toString());
              } else {
                setProfileWeight(userProfile.weight.toString());
              }
            }
          }}
          buttons={[
            { value: 'imperial', label: 'Imperial (ft/in, lbs)' },
            { value: 'metric', label: 'Metric (cm, kg)' },
          ]}
          style={sharedStyles.segmentedButtons}
        />
        
        {unitSystem === 'imperial' ? (
          <>
            <TextInput
              label="Height (feet)"
              value={profileHeightFeet}
              onChangeText={setProfileHeightFeet}
              style={sharedStyles.input}
              mode="outlined"
              keyboardType="numeric"
              placeholder="5"
            />
            <TextInput
              label="Height (inches)"
              value={profileHeightInches}
              onChangeText={setProfileHeightInches}
              style={sharedStyles.input}
              mode="outlined"
              keyboardType="numeric"
              placeholder="10"
            />
          </>
        ) : (
          <TextInput
            label="Height (cm)"
            value={profileHeight}
            onChangeText={setProfileHeight}
            style={sharedStyles.input}
            mode="outlined"
            keyboardType="numeric"
          />
        )}
        
        <TextInput
          label={unitSystem === 'imperial' ? 'Weight (lbs)' : 'Weight (kg)'}
          value={profileWeight}
          onChangeText={setProfileWeight}
          style={sharedStyles.input}
          mode="outlined"
          keyboardType="decimal-pad"
        />
        
        <Text variant="titleSmall" style={sharedStyles.sectionLabel}>
          Gender
        </Text>
        <SegmentedButtons
          value={profileGender || ''}
          onValueChange={(value) => setProfileGender(value as 'male' | 'female' | undefined)}
          buttons={[
            { value: 'male', label: 'Male' },
            { value: 'female', label: 'Female' },
          ]}
          style={sharedStyles.segmentedButtons}
        />
        
        <Text variant="titleSmall" style={sharedStyles.sectionLabel}>
          Activity Level
        </Text>
        <SegmentedButtons
          value={profileActivity}
          onValueChange={(value) => setProfileActivity(value as ActivityLevel)}
          buttons={[
            { value: 'sedentary', label: 'Idle' },
            { value: 'lightly-active', label: 'Light' },
            { value: 'moderately-active', label: 'Moderate' },
            { value: 'very-active', label: 'Active' },
          ]}
          style={sharedStyles.segmentedButtons}
        />
      </FormModal>

        {/* TDEE Goals Modal */}
        <FormModal
          visible={tdeeModal.visible}
          onDismiss={tdeeModal.close}
          title="Calculate Goals from TDEE"
          onSubmit={() => {}}
          submitLabel=""
          cancelLabel="Cancel"
        >
          <Text style={[sharedStyles.sectionLabel, { marginBottom: 16 }]}>
            Your TDEE is {tdee} cal/day. Choose your goal:
          </Text>
          <Button
            mode="contained"
            onPress={() => {
              tdeeModal.close();
              // Set default weight loss rate from profile or default to 1
              setSelectedWeightLossRate(userProfile?.weightLossRate || 1);
              weightLossModal.open();
            }}
            style={[sharedStyles.input, { marginBottom: 12 }]}
            icon="trending-down"
          >
            Weight Loss
          </Button>
          <Button
            mode="contained"
            onPress={() => {
              handleCalculateGoalsFromTDEE('body-recomposition');
              tdeeModal.close();
            }}
            style={[sharedStyles.input, { marginBottom: 12 }]}
            icon="dumbbell"
          >
            Body Recomposition
          </Button>
          <Button
            mode="contained"
            onPress={() => {
              handleCalculateGoalsFromTDEE('maintenance');
              tdeeModal.close();
            }}
            style={[sharedStyles.input, { marginBottom: 12 }]}
            icon="trending-neutral"
          >
            Maintenance
          </Button>
          <Button
            mode="contained"
            onPress={() => {
              handleCalculateGoalsFromTDEE('weight-gain');
              tdeeModal.close();
            }}
            style={sharedStyles.input}
            icon="trending-up"
          >
            Weight Gain
          </Button>
        </FormModal>

        {/* Weight Loss Rate Modal */}
        <FormModal
          visible={weightLossModal.visible}
          onDismiss={weightLossModal.close}
          title="Weight Loss Rate"
          onSubmit={() => {
            handleCalculateGoalsFromTDEE('weight-loss', selectedWeightLossRate);
            weightLossModal.close();
          }}
          submitLabel="Set Goal"
          cancelLabel="Back"
        >
          <Text style={[sharedStyles.sectionLabel, { marginBottom: 8 }]}>
            How fast do you want to lose weight?
          </Text>
          <Text variant="bodySmall" style={{ marginBottom: 16, opacity: 0.7 }}>
            Slower rates are easier to maintain and preserve muscle.
          </Text>
          
          <WeightLossRateOption
            rate={0.5}
            title="Easy"
            description="0.5 lb/week • ~250 cal deficit"
            selected={selectedWeightLossRate === 0.5}
            onPress={() => setSelectedWeightLossRate(0.5)}
            theme={theme}
          />
          <WeightLossRateOption
            rate={1}
            title="Moderate (Recommended)"
            description="1 lb/week • ~500 cal deficit"
            selected={selectedWeightLossRate === 1}
            onPress={() => setSelectedWeightLossRate(1)}
            theme={theme}
            recommended
          />
          <WeightLossRateOption
            rate={1.5}
            title="Aggressive"
            description="1.5 lbs/week • ~750 cal deficit"
            selected={selectedWeightLossRate === 1.5}
            onPress={() => setSelectedWeightLossRate(1.5)}
            theme={theme}
          />
          <WeightLossRateOption
            rate={2}
            title="Very Aggressive"
            description="2 lbs/week • ~1000 cal deficit"
            selected={selectedWeightLossRate === 2}
            onPress={() => setSelectedWeightLossRate(2)}
            theme={theme}
            warning
          />
          
          <Surface style={[styles.warningBox, { backgroundColor: theme.colors.errorContainer, marginTop: 16 }]}>
            <Text style={{ color: theme.colors.onErrorContainer, lineHeight: 20 }}>
              💡 Losing more than 2 lbs/week is not recommended. Higher rates may cause muscle loss.
            </Text>
          </Surface>
        </FormModal>

        {/* GitHub Sync Modal */}
        <FormModal
          visible={syncModal.visible}
          onDismiss={syncModal.close}
          title="GitHub Sync"
          onSubmit={handleSaveSync}
          submitLabel="Save and sync"
        >
          <Text style={[sharedStyles.sectionLabel, { marginBottom: 16 }]}>
            Your food log is stored as one JSON file in a private GitHub repo you own. Use a fine-grained token limited to that repo with Contents read and write. Leave both fields empty to turn sync off.
          </Text>
          <TextInput
            label="Repository (owner/name)"
            value={syncRepo}
            onChangeText={setSyncRepo}
            mode="outlined"
            style={sharedStyles.input}
            placeholder="you/logwell-data"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <TextInput
            label="Token"
            value={syncToken}
            onChangeText={setSyncToken}
            mode="outlined"
            style={sharedStyles.input}
            secureTextEntry
            placeholder="github_pat_..."
            autoCapitalize="none"
            autoCorrect={false}
          />
        </FormModal>

        {/* API Key Modal */}
        <FormModal
          visible={apiKeyModal.visible}
          onDismiss={apiKeyModal.close}
          title="OpenRouter API Key"
          onSubmit={handleSaveApiKey}
          submitLabel="Save API Key"
        >
          <Text style={sharedStyles.sectionLabel}>
            Enter your OpenRouter API key to enable AI-powered food analysis. OpenRouter provides access to multiple AI models including GPT-4, Claude, and Gemini.
          </Text>
          <Text style={[sharedStyles.sectionLabel, { marginTop: 8, marginBottom: 16 }]}>
            Your key is stored locally and securely on your device.
          </Text>
          <TextInput
            label="API Key"
            value={apiKeyInput}
            onChangeText={setApiKeyInput}
            mode="outlined"
            style={sharedStyles.input}
            secureTextEntry
            placeholder="sk-or-..."
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Button
            mode="text"
            onPress={() => Linking.openURL('https://openrouter.ai/keys')}
            style={{ marginTop: 8 }}
            icon="open-in-new"
          >
            Get an API key from OpenRouter
          </Button>
        </FormModal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    padding: 16,
  },
  card: {
    marginBottom: 16,
  },
  profileInfo: {
    marginVertical: 12,
    gap: 12,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.05)',
  },
  infoLabel: {
    opacity: 0.6,
    flex: 1,
  },
  infoValue: {
    flex: 2,
    textAlign: 'right',
    flexWrap: 'wrap',
  },
  infoValueBold: {
    fontWeight: '700',
    fontSize: 16,
  },
  infoUnit: {
    opacity: 0.6,
    fontSize: 14,
  },
  goalsInfo: {
    marginVertical: 12,
    gap: 8,
  },
  fitnessGoalBadge: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    marginVertical: 8,
    alignSelf: 'flex-start',
  },
  metricsInfo: {
    marginVertical: 12,
    gap: 12,
  },
  metricSubtext: {
    opacity: 0.5,
    fontSize: 11,
    textAlign: 'right',
    marginTop: 2,
  },
  metricNote: {
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(0,0,0,0.05)',
    opacity: 0.6,
    lineHeight: 18,
  },
  emptyText: {
    opacity: 0.7,
    marginVertical: 12,
  },
  warningText: {
    marginBottom: 8,
    fontWeight: '500',
  },
  infoText: {
    marginBottom: 8,
    fontWeight: '500',
  },
  button: {
    marginTop: 12,
  },
  goalButtons: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 12,
  },
  buttonFlex: {
    flex: 1,
  },
  warningBox: {
    padding: 12,
    borderRadius: 8,
  },
  rateOption: {
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
  },
  rateOptionSelected: {
    borderWidth: 2,
  },
  rateOptionContent: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  settingsSectionLabel: {
    marginTop: 16,
    marginBottom: 4,
    marginLeft: 16,
    opacity: 0.6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  settingsDivider: {
    marginVertical: 8,
  },
});

// Helper component for weight loss rate selection
function WeightLossRateOption({
  rate,
  title,
  description,
  selected,
  onPress,
  theme,
  recommended,
  warning,
}: {
  rate: WeightLossRate;
  title: string;
  description: string;
  selected: boolean;
  onPress: () => void;
  theme: any;
  recommended?: boolean;
  warning?: boolean;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={[
        styles.rateOption,
        {
          backgroundColor: selected ? theme.colors.primaryContainer : theme.colors.surfaceVariant,
          borderColor: selected ? theme.colors.primary : 'transparent',
          borderWidth: selected ? 2 : 0,
        },
      ]}
    >
      <View style={styles.rateOptionContent}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text
              variant="titleSmall"
              style={{ color: selected ? theme.colors.onPrimaryContainer : theme.colors.onSurfaceVariant }}
            >
              {title}
            </Text>
            {recommended && (
              <Chip compact mode="flat" style={{ backgroundColor: theme.colors.primary }}>
                <Text style={{ color: theme.colors.onPrimary, fontSize: 9 }}>✓</Text>
              </Chip>
            )}
            {warning && (
              <Text style={{ fontSize: 12 }}>⚠️</Text>
            )}
          </View>
          <Text
            variant="bodySmall"
            style={{ color: selected ? theme.colors.onPrimaryContainer : theme.colors.onSurfaceVariant, opacity: 0.8 }}
          >
            {description}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

export default ProfileScreen;