import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Image,
  ImageBackground,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { NavigationBar } from 'expo-navigation-bar';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { apiRequest, getApiBaseUrl } from './src/api';

const TOKEN_KEY = 'bbdms_access_token';
const DONOR_PLACEHOLDER = require('./assets/donor-placeholder.jpg');
const HOME_BANNERS = [
  {
    key: 'donation',
    image: require('./assets/home-donation-banner.jpg'),
    title: 'A little help can mean everything.',
    description: 'Search active donors by blood group and location.',
  },
  {
    key: 'hero',
    image: require('./assets/donation-promo.jpg'),
    title: 'Be a hero. Give blood.',
    description: 'Find a donor and make a difference in your community.',
  },
];
const PAGE_TYPES = [
  { type: 'aboutus', label: 'About Us' },
  { type: 'donor', label: 'Why Become a Donor' },
];

function valueOf(object, ...keys) {
  for (const key of keys) {
    if (object && object[key] !== undefined && object[key] !== null) return object[key];
  }
  return '';
}

function asArray(data, key) {
  if (Array.isArray(data)) return data;
  if (key && Array.isArray(data?.[key])) return data[key];
  return [];
}

function websitePageText(value) {
  return String(value || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/li\s*>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|ul|ol)\s*>/gi, '\n\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#(?:39|039);|&apos;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function Button({ title, onPress, secondary = false, disabled = false, small = false }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.buttonSecondary,
        small && styles.buttonSmall,
        disabled && styles.buttonDisabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <Text style={[styles.buttonText, secondary && styles.buttonSecondaryText, small && styles.buttonSmallText]}>
        {title}
      </Text>
    </Pressable>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  secureTextEntry,
  keyboardType,
  multiline = false,
  autoCapitalize = 'sentences',
}) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        autoCapitalize={autoCapitalize}
        keyboardType={keyboardType}
        multiline={multiline}
        onChangeText={onChangeText}
        placeholder={placeholder || label}
        placeholderTextColor={COLORS.muted}
        secureTextEntry={secureTextEntry}
        style={[styles.input, multiline && styles.multilineInput]}
        value={value}
      />
    </View>
  );
}

function SectionTitle({ eyebrow, title, action }) {
  return (
    <View style={styles.sectionTitleRow}>
      <View>
        {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {action}
    </View>
  );
}

const COLORS = {
  background: '#F8F5F3',
  surface: '#FFFFFF',
  ink: '#261F1E',
  muted: '#8B817E',
  line: '#EEE6E2',
  primary: '#A91F34',
  pale: '#FFF0EE',
  green: '#26724F',
};

function BBDMSApp() {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const homeBannerWidth = Math.max(0, windowWidth - insets.left - insets.right - 40);
  const [session, setSession] = useState(null);
  const [booting, setBooting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [navigationHistory, setNavigationHistory] = useState([]);
  const [screen, setScreen] = useState('home');
  const [authRole, setAuthRole] = useState('donor');
  const [authMode, setAuthMode] = useState('login');
  const [authGroups, setAuthGroups] = useState([]);
  const [forgotFields, setForgotFields] = useState({ email: '', mobileNumber: '', newPassword: '', confirmPassword: '' });
  const [authFields, setAuthFields] = useState({
    identifier: '',
    password: '',
    fullName: '',
    mobileNumber: '',
    email: '',
    age: '',
    gender: 'Female',
    bloodGroup: 'O+',
    address: '',
    message: '',
  });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [data, setData] = useState({});
  const [selectedGroup, setSelectedGroup] = useState('All');
  const [locationText, setLocationText] = useState('');
  const [locationQuery, setLocationQuery] = useState('');
  const [adminSearch, setAdminSearch] = useState('');
  const [adminSearchQuery, setAdminSearchQuery] = useState('');
  const [newBloodGroup, setNewBloodGroup] = useState('');
  const [requestDonor, setRequestDonor] = useState(null);
  const [requestFields, setRequestFields] = useState({
    name: '',
    email: '',
    contactNumber: '',
    bloodRequirefor: '',
    message: '',
  });
  const [profileFields, setProfileFields] = useState({});
  const [passwordFields, setPasswordFields] = useState({ currentPassword: '', newPassword: '' });
  const [contactFields, setContactFields] = useState({});
  const [adminProfileFields, setAdminProfileFields] = useState({});
  const [selectedPage, setSelectedPage] = useState('aboutus');
  const [pageDetail, setPageDetail] = useState('');
  const [homeBannerIndex, setHomeBannerIndex] = useState(0);

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      try {
        const token = await SecureStore.getItemAsync(TOKEN_KEY);
        if (!token) return;
        const current = await apiRequest('auth/me', { token });
        if (active) {
          setSession({ ...current, token });
          setScreen(current.role === 'admin' ? 'dashboard' : 'home');
        }
      } catch (requestError) {
        if (active) setError(requestError.message);
      } finally {
        if (active) setBooting(false);
      }
    }
    restoreSession();
    return () => {
      active = false;
    };
  }, []);

  const goBack = useCallback(() => {
    if (navigationHistory.length === 0) return false;
    setScreen(navigationHistory[navigationHistory.length - 1]);
    setNavigationHistory((current) => current.slice(0, -1));
    setNavigationOpen(false);
    setError('');
    setNotice('');
    return true;
  }, [navigationHistory]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (navigationOpen) {
        setNavigationOpen(false);
        return true;
      }
      if (requestDonor) {
        setRequestDonor(null);
        return true;
      }
      return goBack();
    });
    return () => subscription.remove();
  }, [goBack, navigationOpen, requestDonor]);

  useEffect(() => {
    const timer = setTimeout(() => setLocationQuery(locationText.trim()), 350);
    return () => clearTimeout(timer);
  }, [locationText]);

  useEffect(() => {
    const timer = setTimeout(() => setAdminSearchQuery(adminSearch.trim()), 350);
    return () => clearTimeout(timer);
  }, [adminSearch]);

  useEffect(() => {
    if (authMode !== 'register' || !getApiBaseUrl()) return undefined;
    let active = true;
    apiRequest('public/blood-groups')
      .then((result) => {
        const groups = asArray(result, 'groups').map((item) => (
          typeof item === 'string' ? item : valueOf(item, 'bloodGroup', 'BloodGroup')
        ));
        if (active) {
          setAuthGroups(groups);
          if (groups.length > 0) {
            setAuthFields((current) => ({
              ...current,
              bloodGroup: groups.includes(current.bloodGroup) ? current.bloodGroup : groups[0],
            }));
          }
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      });
    return () => {
      active = false;
    };
  }, [authMode]);

  const reload = useCallback(() => setRefreshKey((current) => current + 1), []);

  useEffect(() => {
    if (!session) return undefined;
    let active = true;
    async function loadScreen() {
      setError('');
      setBusy(true);
      try {
        let nextData = {};
        if (screen === 'home') {
          const [groups, donors] = await Promise.all([
            apiRequest('public/blood-groups'),
            apiRequest('public/donors', {
              params: {
                bloodGroup: selectedGroup === 'All' ? '' : selectedGroup,
                location: locationQuery,
              },
            }),
          ]);
          nextData = {
            groups: asArray(groups, 'groups'),
            donors: asArray(donors, 'donors'),
          };
        } else if (screen === 'requests' && session.role === 'donor') {
          const result = await apiRequest('donor/requests', { token: session.token });
          nextData = { requests: asArray(result, 'requests') };
        } else if (screen === 'profile' && session.role === 'donor') {
          const result = await apiRequest('donor/profile', { token: session.token });
          const profile = result.user || result.profile || result;
          nextData = { profile };
          setProfileFields({
            fullName: valueOf(profile, 'fullName', 'FullName', 'name'),
            mobileNumber: valueOf(profile, 'mobileNumber', 'MobileNumber'),
            email: valueOf(profile, 'email', 'EmailId'),
            age: String(valueOf(profile, 'age', 'Age') || ''),
            gender: valueOf(profile, 'gender', 'Gender'),
            bloodGroup: valueOf(profile, 'bloodGroup', 'BloodGroup'),
            address: valueOf(profile, 'address', 'Address'),
            message: valueOf(profile, 'message', 'Message'),
          });
        } else if (screen === 'aboutus' || screen === 'why-become-donor') {
          const type = screen === 'aboutus' ? 'aboutus' : 'donor';
          const page = await apiRequest('public/pages', { params: { type } });
          nextData = { page };
        } else if (screen === 'dashboard' && session.role === 'admin') {
          nextData = await apiRequest('admin/dashboard', { token: session.token });
        } else if (screen === 'admin-donors' && session.role === 'admin') {
          const result = await apiRequest('admin/donors', {
            token: session.token,
            params: { query: adminSearchQuery },
          });
          nextData = { donors: asArray(result, 'donors') };
        } else if (screen === 'admin-requests' && session.role === 'admin') {
          const result = await apiRequest('admin/requests', {
            token: session.token,
            params: { search: adminSearchQuery },
          });
          nextData = { requests: asArray(result, 'requests') };
        } else if (screen === 'admin-groups' && session.role === 'admin') {
          const result = await apiRequest('admin/blood-groups', { token: session.token });
          nextData = { groups: asArray(result, 'groups') };
        } else if (screen === 'admin-queries' && session.role === 'admin') {
          const result = await apiRequest('admin/contact-queries', { token: session.token });
          nextData = { queries: asArray(result, 'queries') };
        } else if (screen === 'admin-settings' && session.role === 'admin') {
          const [contact, pages, profile] = await Promise.all([
            apiRequest('admin/contact-info', { token: session.token }),
            apiRequest('admin/pages', { token: session.token }),
            apiRequest('admin/profile', { token: session.token }),
          ]);
          const contactInfo = contact.contactInfo || contact;
          const adminProfile = profile.profile || profile;
          const pagesList = asArray(pages, 'pages');
          nextData = { contactInfo, pages: pagesList, adminProfile };
          setContactFields({
            address: valueOf(contactInfo, 'address', 'Address'),
            email: valueOf(contactInfo, 'email', 'EmailId'),
            contactNo: valueOf(contactInfo, 'contactNumber', 'contactNo', 'ContactNo'),
          });
          setAdminProfileFields({
            adminName: valueOf(adminProfile, 'adminName', 'AdminName', 'name'),
            mobileNumber: valueOf(adminProfile, 'mobileNumber', 'MobileNumber'),
            email: valueOf(adminProfile, 'email', 'Email'),
          });
          const page = pagesList.find((item) => item.type === selectedPage);
          setPageDetail(page?.detail || '');
        }
        if (active) setData((current) => ({ ...current, [screen]: nextData }));
      } catch (requestError) {
        if (active) setError(requestError.message);
      } finally {
        if (active) setBusy(false);
      }
    }
    loadScreen();
    return () => {
      active = false;
    };
  }, [
    session,
    screen,
    selectedGroup,
    locationQuery,
    adminSearchQuery,
    selectedPage,
    refreshKey,
  ]);

  const visibleBloodGroups = useMemo(() => {
    const fetched = data.home?.groups || [];
    const groups = fetched.map((item) => (typeof item === 'string' ? item : valueOf(item, 'bloodGroup', 'BloodGroup')));
    return ['All', ...new Set(groups.filter(Boolean))];
  }, [data.home?.groups]);

  async function submitAuth() {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const route = authMode === 'register' ? 'auth/register' : 'auth/login';
      const body = authMode === 'register'
        ? { ...authFields }
        : {
            role: authRole,
            identifier: authFields.identifier.trim(),
            password: authFields.password,
          };
      const result = await apiRequest(route, { method: 'POST', body });
      if (!result.token) throw new Error('The server did not return a sign-in token.');
      await SecureStore.setItemAsync(TOKEN_KEY, result.token);
      const nextSession = { ...result, role: result.role || authRole };
      setSession(nextSession);
      setScreen(nextSession.role === 'admin' ? 'dashboard' : 'home');
      setNavigationHistory([]);
      setData({});
      setAuthFields({
        identifier: '',
        password: '',
        fullName: '',
        mobileNumber: '',
        email: '',
        age: '',
        gender: 'Female',
        bloodGroup: 'O+',
        address: '',
        message: '',
      });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword() {
    setError('');
    setNotice('');
    if (forgotFields.newPassword !== forgotFields.confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setBusy(true);
    try {
      await apiRequest('auth/reset-password', {
        method: 'POST',
        body: {
          role: authRole,
          email: forgotFields.email.trim(),
          mobileNumber: forgotFields.mobileNumber.trim(),
          newPassword: forgotFields.newPassword,
        },
      });
      setAuthFields((current) => ({
        ...current,
        identifier: '',
        password: '',
      }));
      setForgotFields({ email: '', mobileNumber: '', newPassword: '', confirmPassword: '' });
      setAuthMode('login');
      setNotice('Password reset. Sign in with your new password.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    const token = session?.token;
    setBusy(true);
    setError('');
    try {
      if (token) await apiRequest('auth/logout', { method: 'POST', token });
    } catch (requestError) {
      setError(`Signed out locally. The server token could not be revoked: ${requestError.message}`);
    } finally {
      await SecureStore.deleteItemAsync(TOKEN_KEY);
      setSession(null);
      setData({});
      setScreen('home');
      setNavigationHistory([]);
      setBusy(false);
    }
  }

  async function runAction(action, successMessage) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await action();
      if (successMessage) setNotice(successMessage);
      reload();
      return true;
    } catch (requestError) {
      setError(requestError.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function confirmAction(title, message, action) {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Continue', style: 'destructive', onPress: action },
    ]);
  }

  function updateForm(setter, key, value) {
    setter((current) => ({ ...current, [key]: value }));
  }

  async function submitBloodRequest() {
    if (!requestDonor) return;
    await runAction(async () => {
      await apiRequest('public/blood-requests', {
        method: 'POST',
        body: { ...requestFields, donorId: valueOf(requestDonor, 'id', 'donorId') },
      });
      setRequestDonor(null);
      setRequestFields({ name: '', email: '', contactNumber: '', bloodRequirefor: '', message: '' });
    }, 'Your blood request was sent.');
  }

  async function saveProfile() {
    const { fullName, ...fields } = profileFields;
    await runAction(() => apiRequest('donor/profile', {
      method: 'PUT',
      token: session.token,
      body: { ...fields, name: fullName },
    }), 'Profile updated.');
  }

  async function changePassword() {
    await runAction(async () => {
      await apiRequest(session.role === 'admin' ? 'admin/change-password' : 'donor/change-password', {
        method: 'POST',
        token: session.token,
        body: passwordFields,
      });
      setPasswordFields({ currentPassword: '', newPassword: '' });
    }, 'Password updated.');
  }

  async function adminCreateDonor() {
    const fields = {
      ...profileFields,
    };
    const saved = await runAction(() => apiRequest('admin/donors', {
      method: 'POST',
      token: session.token,
      body: fields,
    }), 'Donor added.');
    if (saved) setProfileFields({});
  }

  const navigate = (nextScreen) => {
    setError('');
    setNotice('');
    setNavigationOpen(false);
    if (nextScreen !== screen) {
      setNavigationHistory((current) => [...current, screen].slice(-20));
    }
    setScreen(nextScreen);
  };

  if (booting) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.centered}>
          <ActivityIndicator color={COLORS.primary} size="large" />
          <Text style={styles.loadingText}>Connecting to BBDMS</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!session) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="dark-content" />
        <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.flex}
        >
          <ScrollView contentContainerStyle={styles.authContent} keyboardShouldPersistTaps="handled">
            <View style={styles.authBrand}>
              <View style={styles.brandMark}><Text style={styles.brandMarkText}>+</Text></View>
              <View>
                <Text style={styles.brandName}>BBDMS</Text>
                <Text style={styles.brandCaption}>BLOOD DONOR NETWORK</Text>
              </View>
            </View>
            <ImageBackground
              imageStyle={styles.authHeroImage}
              resizeMode="cover"
              source={HOME_BANNERS[0].image}
              style={styles.authHero}
            >
              <View pointerEvents="none" style={styles.authHeroShade} />
              <Text style={styles.eyebrowLight}>GIVE BLOOD. SHARE LIFE.</Text>
              <Text style={styles.authTitle}>Care starts with{'\n'}a connection.</Text>
              <Text style={styles.authSubtitle}>Sign in to find donors, manage requests, and keep your details up to date.</Text>
            </ImageBackground>
            <View style={styles.card}>
              <View style={styles.roleRow}>
                {['donor', 'admin'].map((role) => (
                  <Pressable
                    accessibilityRole="button"
                    key={role}
                    onPress={() => {
                      setAuthRole(role);
                      setAuthMode('login');
                      setError('');
                      setNotice('');
                    }}
                    style={[styles.roleOption, authRole === role && styles.roleOptionSelected]}
                  >
                    <Text style={[styles.roleOptionText, authRole === role && styles.roleOptionTextSelected]}>
                      {role === 'donor' ? 'Donor' : 'Admin'}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.formTitle}>
                {authMode === 'register'
                  ? 'Create donor account'
                  : authMode === 'forgot'
                    ? `Reset ${authRole === 'admin' ? 'admin' : 'donor'} password`
                    : `${authRole === 'admin' ? 'Admin' : 'Donor'} sign in`}
              </Text>
              {authMode === 'login' ? (
                <>
                  <Field
                    label={authRole === 'admin' ? 'Username' : 'Email'}
                    autoCapitalize={authRole === 'admin' ? 'none' : 'none'}
                    keyboardType={authRole === 'admin' ? 'default' : 'email-address'}
                    value={authFields.identifier}
                    onChangeText={(value) => updateForm(setAuthFields, 'identifier', value)}
                  />
                  <Field
                    label="Password"
                    secureTextEntry
                    autoCapitalize="none"
                    value={authFields.password}
                    onChangeText={(value) => updateForm(setAuthFields, 'password', value)}
                  />
                </>
              ) : authMode === 'forgot' ? (
                <>
                  <Text style={styles.resetInstruction}>Enter the email and mobile number registered to your account, then choose a new password.</Text>
                  <Field label="Email" keyboardType="email-address" autoCapitalize="none" value={forgotFields.email} onChangeText={(value) => updateForm(setForgotFields, 'email', value)} />
                  <Field label="Registered mobile number" keyboardType="phone-pad" autoCapitalize="none" value={forgotFields.mobileNumber} onChangeText={(value) => updateForm(setForgotFields, 'mobileNumber', value)} />
                  <Field label="New password" secureTextEntry autoCapitalize="none" value={forgotFields.newPassword} onChangeText={(value) => updateForm(setForgotFields, 'newPassword', value)} />
                  <Field label="Confirm new password" secureTextEntry autoCapitalize="none" value={forgotFields.confirmPassword} onChangeText={(value) => updateForm(setForgotFields, 'confirmPassword', value)} />
                </>
              ) : (
                <>
                  <Field label="Full name" value={authFields.fullName} onChangeText={(value) => updateForm(setAuthFields, 'fullName', value)} />
                  <Field label="Mobile number" keyboardType="phone-pad" value={authFields.mobileNumber} onChangeText={(value) => updateForm(setAuthFields, 'mobileNumber', value)} />
                  <Field label="Email" keyboardType="email-address" autoCapitalize="none" value={authFields.email} onChangeText={(value) => updateForm(setAuthFields, 'email', value)} />
                  <View style={styles.inlineFields}>
                    <View style={styles.inlineField}><Field label="Age" keyboardType="number-pad" value={authFields.age} onChangeText={(value) => updateForm(setAuthFields, 'age', value)} /></View>
                    <View style={styles.inlineField}>
                      <Text style={styles.fieldLabel}>Blood group</Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                        {authGroups.map((group) => (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityState={{ selected: authFields.bloodGroup === group }}
                            key={group}
                            onPress={() => updateForm(setAuthFields, 'bloodGroup', group)}
                            style={[styles.chip, authFields.bloodGroup === group && styles.chipSelected]}
                          >
                            <Text style={[styles.chipText, authFields.bloodGroup === group && styles.chipTextSelected]}>{group}</Text>
                          </Pressable>
                        ))}
                      </ScrollView>
                      {authGroups.length === 0 ? <Text style={styles.fieldHint}>Add blood groups in the admin tools before registering donors.</Text> : null}
                    </View>
                  </View>
                  <Field label="Gender" value={authFields.gender} onChangeText={(value) => updateForm(setAuthFields, 'gender', value)} />
                  <Field label="Address" value={authFields.address} onChangeText={(value) => updateForm(setAuthFields, 'address', value)} />
                  <Field label="About you" multiline value={authFields.message} onChangeText={(value) => updateForm(setAuthFields, 'message', value)} />
                  <Field label="Create password" secureTextEntry autoCapitalize="none" value={authFields.password} onChangeText={(value) => updateForm(setAuthFields, 'password', value)} />
                </>
              )}
              {error ? <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text> : null}
              {notice ? <Text style={styles.authSuccess}>{notice}</Text> : null}
              {!getApiBaseUrl() ? (
                <Text style={styles.setupText}>Set EXPO_PUBLIC_API_URL in mobile/.env.local to connect this app to your XAMPP server.</Text>
              ) : null}
              <Button
                title={busy ? 'Please wait…' : authMode === 'register' ? 'Create account' : authMode === 'forgot' ? 'Reset password' : 'Sign in'}
                disabled={busy || !getApiBaseUrl() || (authMode === 'register' && authGroups.length === 0)}
                onPress={authMode === 'forgot' ? resetPassword : submitAuth}
              />
              {authMode === 'login' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setAuthMode('forgot');
                    setError('');
                    setNotice('');
                  }}
                  style={styles.authSwitch}
                >
                  <Text style={styles.authSwitchText}>Forgot password?</Text>
                </Pressable>
              ) : null}
              {authRole === 'donor' && authMode !== 'forgot' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setAuthMode(authMode === 'login' ? 'register' : 'login');
                    setError('');
                    setNotice('');
                  }}
                  style={styles.authSwitch}
                >
                  <Text style={styles.authSwitchText}>
                    {authMode === 'login' ? 'New donor? Create an account' : 'Already registered? Sign in'}
                  </Text>
                </Pressable>
              ) : null}
              {authMode === 'forgot' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setAuthMode('login');
                    setError('');
                    setNotice('');
                  }}
                  style={styles.authSwitch}
                >
                  <Text style={styles.authSwitchText}>Back to sign in</Text>
                </Pressable>
              ) : null}
            </View>
            <Text style={styles.authFootnote}>Admin accounts are created and managed in the existing BBDMS database.</Text>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  const isAdmin = session.role === 'admin';
  const currentUser = session.user || {};
  const headerName = valueOf(currentUser, 'name', 'fullName', 'adminName', 'AdminName') || (isAdmin ? 'Administrator' : 'Donor');

  function renderHome() {
    const donors = data.home?.donors || [];
    const groups = data.home?.groups || [];
    return (
      <>
        <View style={styles.heroCarousel}>
          <ScrollView
            horizontal
            nestedScrollEnabled
            onMomentumScrollEnd={(event) => {
              if (homeBannerWidth > 0) {
                setHomeBannerIndex(Math.round(event.nativeEvent.contentOffset.x / homeBannerWidth));
              }
            }}
            pagingEnabled
            showsHorizontalScrollIndicator={false}
          >
            {HOME_BANNERS.map((banner) => (
              <ImageBackground
                imageStyle={styles.heroImage}
                key={banner.key}
                resizeMode="cover"
                source={banner.image}
                style={[styles.heroSlide, { width: homeBannerWidth }]}
              >
                <View pointerEvents="none" style={styles.heroImageShade} />
                <Text style={styles.heroEyebrow}>BLOOD DONOR NETWORK</Text>
                <Text style={styles.heroTitle}>{banner.title}</Text>
                <Text style={styles.heroDescription}>{banner.description}</Text>
                <View style={styles.liveBadge}><View style={styles.liveDot} /><Text style={styles.liveBadgeText}>Connected to BBDMS</Text></View>
              </ImageBackground>
            ))}
          </ScrollView>
          <View accessibilityLabel={`Photo ${homeBannerIndex + 1} of ${HOME_BANNERS.length}`} style={styles.heroIndicators}>
            {HOME_BANNERS.map((banner, index) => (
              <View key={banner.key} style={[styles.heroIndicator, index === homeBannerIndex && styles.heroIndicatorActive]} />
            ))}
          </View>
        </View>

        <SectionTitle eyebrow="FIND A MATCH" title="Search donors" />
        <View style={styles.card}>
          <Field
            label="City or area"
            placeholder="Type a location"
            value={locationText}
            onChangeText={setLocationText}
          />
          <Text style={styles.fieldLabel}>Blood group</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {visibleBloodGroups.map((group) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: selectedGroup === group }}
                key={group}
                onPress={() => setSelectedGroup(group)}
                style={[styles.chip, selectedGroup === group && styles.chipSelected]}
              >
                <Text style={[styles.chipText, selectedGroup === group && styles.chipTextSelected]}>{group}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        <SectionTitle
          eyebrow="ACTIVE DONORS"
          title={`${donors.length} ${donors.length === 1 ? 'donor' : 'donors'} found`}
          action={<Pressable onPress={reload}><Text style={styles.textAction}>Refresh</Text></Pressable>}
        />
        {busy && donors.length === 0 ? <ActivityIndicator color={COLORS.primary} style={styles.inlineLoader} /> : null}
        {!busy && donors.length === 0 ? (
          <EmptyState title="No donors found" detail="Try another blood group or location." />
        ) : donors.map((donor) => (
          <View key={String(valueOf(donor, 'id'))} style={styles.listCard}>
            <View style={styles.avatar}>
              <Image accessible={false} resizeMode="cover" source={DONOR_PLACEHOLDER} style={styles.avatarImage} />
            </View>
            <View style={styles.listMain}>
              <Text style={styles.listTitle}>{valueOf(donor, 'name', 'fullName', 'FullName')}</Text>
              <Text style={styles.listSubtitle}>{valueOf(donor, 'location', 'address', 'Address') || 'Location not provided'}</Text>
            </View>
            <View style={styles.bloodBadge}><Text style={styles.bloodBadgeText}>{valueOf(donor, 'bloodGroup', 'BloodGroup')}</Text></View>
            <Button title="Request" small onPress={() => setRequestDonor(donor)} />
          </View>
        ))}
        <Text style={styles.privacyNote}>Donor contact details are not shown publicly. Send a request through BBDMS to get in touch.</Text>
      </>
    );
  }

  function renderRequests() {
    const requests = data.requests?.requests || data.requests || [];
    return (
      <>
        <SectionTitle eyebrow="DONOR ACCOUNT" title="Requests received" action={<Pressable onPress={reload}><Text style={styles.textAction}>Refresh</Text></Pressable>} />
        {busy && requests.length === 0 ? <ActivityIndicator color={COLORS.primary} style={styles.inlineLoader} /> : null}
        {!busy && requests.length === 0 ? <EmptyState title="No requests yet" detail="Requests sent to you will appear here." /> : null}
        {requests.map((request, index) => (
          <View key={String(valueOf(request, 'id', 'ID') || index)} style={styles.card}>
            <Text style={styles.listTitle}>{valueOf(request, 'name', 'requesterName')}</Text>
            <Text style={styles.listSubtitle}>{valueOf(request, 'email', 'EmailId')} · {valueOf(request, 'contactNumber', 'ContactNumber')}</Text>
            <View style={styles.requestMeta}>
              <Text style={styles.requestMetaText}>For: {valueOf(request, 'bloodRequirefor', 'bloodRequiredFor', 'BloodRequirefor') || 'Not specified'}</Text>
              <Text style={styles.requestMetaText}>{valueOf(request, 'createdAt', 'applyDate', 'ApplyDate')}</Text>
            </View>
            {valueOf(request, 'message', 'Message') ? <Text style={styles.bodyText}>{valueOf(request, 'message', 'Message')}</Text> : null}
          </View>
        ))}
      </>
    );
  }

  function renderProfile() {
    return (
      <>
        <SectionTitle eyebrow="YOUR ACCOUNT" title="Donor profile" />
        <View style={styles.card}>
          <Field label="Full name" value={profileFields.fullName || ''} onChangeText={(value) => updateForm(setProfileFields, 'fullName', value)} />
          <Field label="Mobile number" keyboardType="phone-pad" value={profileFields.mobileNumber || ''} onChangeText={(value) => updateForm(setProfileFields, 'mobileNumber', value)} />
          <View style={styles.fieldWrap}>
            <Text style={styles.fieldLabel}>Email</Text>
            <Text style={styles.readOnlyField}>{profileFields.email || 'Not provided'}</Text>
          </View>
          <View style={styles.inlineFields}>
            <View style={styles.inlineField}><Field label="Age" keyboardType="number-pad" value={String(profileFields.age || '')} onChangeText={(value) => updateForm(setProfileFields, 'age', value)} /></View>
            <View style={styles.inlineField}><Field label="Blood group" value={profileFields.bloodGroup || ''} onChangeText={(value) => updateForm(setProfileFields, 'bloodGroup', value)} /></View>
          </View>
          <Field label="Gender" value={profileFields.gender || ''} onChangeText={(value) => updateForm(setProfileFields, 'gender', value)} />
          <Field label="Address" value={profileFields.address || ''} onChangeText={(value) => updateForm(setProfileFields, 'address', value)} />
          <Field label="About you" multiline value={profileFields.message || ''} onChangeText={(value) => updateForm(setProfileFields, 'message', value)} />
          <Button title="Save profile" disabled={busy} onPress={saveProfile} />
        </View>
        <SectionTitle eyebrow="SECURITY" title="Change password" />
        <View style={styles.card}>
          <Field label="Current password" secureTextEntry autoCapitalize="none" value={passwordFields.currentPassword} onChangeText={(value) => updateForm(setPasswordFields, 'currentPassword', value)} />
          <Field label="New password" secureTextEntry autoCapitalize="none" value={passwordFields.newPassword} onChangeText={(value) => updateForm(setPasswordFields, 'newPassword', value)} />
          <Button title="Update password" secondary disabled={busy} onPress={changePassword} />
        </View>
      </>
    );
  }

  function renderPublicPage() {
    const page = data[screen]?.page || {};
    const pageText = websitePageText(valueOf(page, 'detail'));
    const fallbackTitle = screen === 'aboutus' ? 'About Us' : 'Why Become a Donor';
    return (
      <>
        <SectionTitle
          eyebrow="BBDMS"
          title={valueOf(page, 'pageName', 'PageName') || fallbackTitle}
        />
        {busy && !pageText ? <ActivityIndicator color={COLORS.primary} style={styles.inlineLoader} /> : null}
        {pageText ? (
          <View style={styles.card}>
            <Text selectable style={styles.pageContentText}>{pageText}</Text>
          </View>
        ) : !busy ? (
          <EmptyState title="Page content is unavailable" detail="Please try again later." />
        ) : null}
      </>
    );
  }

  function renderDashboard() {
    const dashboard = data.dashboard || {};
    const stats = dashboard.counts || dashboard.stats || dashboard;
    const cards = [
      { label: 'Donors', value: valueOf(stats, 'donors', 'donorCount', 'totalDonors') || 0 },
      { label: 'Blood requests', value: valueOf(stats, 'bloodRequests', 'requests', 'requestCount', 'totalRequests') || 0 },
      { label: 'Blood groups', value: valueOf(stats, 'bloodGroups') || 0 },
      { label: 'Contact queries', value: valueOf(stats, 'contactQueries', 'queries', 'queryCount', 'totalQueries') || 0 },
    ];
    return (
      <>
        <View style={styles.adminHero}>
          <Text style={styles.heroEyebrow}>ADMIN CONSOLE</Text>
          <Text style={styles.adminWelcome}>Welcome, {headerName}</Text>
          <Text style={styles.adminDescription}>Manage donors and requests in your BBDMS database.</Text>
        </View>
        <SectionTitle eyebrow="AT A GLANCE" title="Dashboard" action={<Pressable onPress={reload}><Text style={styles.textAction}>Refresh</Text></Pressable>} />
        <View style={styles.statsGrid}>
          {cards.map((card) => (
            <View key={card.label} style={styles.statCard}>
              <Text style={styles.statValue}>{card.value}</Text>
              <Text style={styles.statLabel}>{card.label}</Text>
            </View>
          ))}
        </View>
        <SectionTitle eyebrow="QUICK ACCESS" title="Manage BBDMS" />
        <View style={styles.menuGrid}>
          <MenuCard title="Donors" detail="Review and manage donor records" onPress={() => navigate('admin-donors')} />
          <MenuCard title="Blood requests" detail="Review requests from the website and app" onPress={() => navigate('admin-requests')} />
          <MenuCard title="Blood groups" detail="Add or remove blood groups" onPress={() => navigate('admin-groups')} />
          <MenuCard title="Contact & pages" detail="Manage website information and messages" onPress={() => navigate('admin-more')} />
        </View>
      </>
    );
  }

  function renderAdminDonors() {
    const donors = data['admin-donors']?.donors || [];
    return (
      <>
        <SectionTitle eyebrow="ADMINISTRATION" title="Donors" action={<Pressable onPress={reload}><Text style={styles.textAction}>Refresh</Text></Pressable>} />
        <Field label="Search donors" placeholder="Name, phone, or email" value={adminSearch} onChangeText={setAdminSearch} />
        <Button
          title="Add donor"
          secondary
          onPress={() => {
            setProfileFields({ fullName: '', mobileNumber: '', email: '', age: '', gender: '', bloodGroup: 'O+', address: '', message: '' });
            navigate('admin-add-donor');
          }}
        />
        {busy && donors.length === 0 ? <ActivityIndicator color={COLORS.primary} style={styles.inlineLoader} /> : null}
        {!busy && donors.length === 0 ? <EmptyState title="No donor records" detail="Try a different search, or add a donor." /> : null}
        {donors.map((donor) => {
          const id = valueOf(donor, 'id', 'donorId');
          const active = Number(valueOf(donor, 'status', 'Status')) === 1;
          return (
            <View key={String(id)} style={styles.card}>
              <View style={styles.listHeader}>
                <View style={styles.listMain}>
                  <Text style={styles.listTitle}>{valueOf(donor, 'name', 'fullName', 'FullName')}</Text>
                  <Text style={styles.listSubtitle}>{valueOf(donor, 'mobileNumber', 'MobileNumber')} · {valueOf(donor, 'email', 'EmailId')}</Text>
                </View>
                <View style={styles.bloodBadge}><Text style={styles.bloodBadgeText}>{valueOf(donor, 'bloodGroup', 'BloodGroup')}</Text></View>
              </View>
              <Text style={styles.bodyText}>{valueOf(donor, 'address', 'Address')}</Text>
              <View style={styles.adminActions}>
                <Button
                  title={active ? 'Hide from search' : 'Make public'}
                  small
                  secondary={!active}
                  disabled={busy}
                  onPress={() => runAction(() => apiRequest('admin/donors/visibility', {
                    method: 'PATCH',
                    token: session.token,
                    body: { id, status: active ? 0 : 1 },
                  }), active ? 'Donor hidden.' : 'Donor is now public.')}
                />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => confirmAction('Delete donor?', 'This permanently removes the donor and all blood requests linked to them. Use “Hide from search” if you only need to make them private.', () => runAction(() => apiRequest('admin/donors/delete', { method: 'DELETE', token: session.token, params: { id } }), 'Donor and linked requests deleted.'))}
                >
                  <Text style={styles.dangerAction}>Delete</Text>
                </Pressable>
              </View>
            </View>
          );
        })}
      </>
    );
  }

  function renderAdminAddDonor() {
    return (
      <>
        <SectionTitle eyebrow="ADMINISTRATION" title="Add donor" />
        <View style={styles.card}>
          <Field label="Full name" value={profileFields.fullName || ''} onChangeText={(value) => updateForm(setProfileFields, 'fullName', value)} />
          <Field label="Mobile number" keyboardType="phone-pad" value={profileFields.mobileNumber || ''} onChangeText={(value) => updateForm(setProfileFields, 'mobileNumber', value)} />
          <Field label="Email" keyboardType="email-address" autoCapitalize="none" value={profileFields.email || ''} onChangeText={(value) => updateForm(setProfileFields, 'email', value)} />
          <Field label="Age" keyboardType="number-pad" value={String(profileFields.age || '')} onChangeText={(value) => updateForm(setProfileFields, 'age', value)} />
          <Field label="Gender" value={profileFields.gender || ''} onChangeText={(value) => updateForm(setProfileFields, 'gender', value)} />
          <Field label="Blood group" value={profileFields.bloodGroup || ''} onChangeText={(value) => updateForm(setProfileFields, 'bloodGroup', value)} />
          <Field label="Address" value={profileFields.address || ''} onChangeText={(value) => updateForm(setProfileFields, 'address', value)} />
          <Field label="About donor" multiline value={profileFields.message || ''} onChangeText={(value) => updateForm(setProfileFields, 'message', value)} />
          <Field label="Initial password (at least 8 characters)" secureTextEntry autoCapitalize="none" value={profileFields.password || ''} onChangeText={(value) => updateForm(setProfileFields, 'password', value)} />
          <Text style={styles.privacyNote}>Share this initial password securely. The donor can change it after signing in with their email.</Text>
          <Button title="Add donor" disabled={busy || !profileFields.password} onPress={adminCreateDonor} />
        </View>
      </>
    );
  }

  function renderAdminRequests() {
    const requests = data['admin-requests']?.requests || [];
    return (
      <>
        <SectionTitle eyebrow="ADMINISTRATION" title="Blood requests" action={<Pressable onPress={reload}><Text style={styles.textAction}>Refresh</Text></Pressable>} />
        <Field label="Search requests" placeholder="Donor or requester name / phone" value={adminSearch} onChangeText={setAdminSearch} />
        {busy && requests.length === 0 ? <ActivityIndicator color={COLORS.primary} style={styles.inlineLoader} /> : null}
        {!busy && requests.length === 0 ? <EmptyState title="No requests found" detail="Requests will appear here when someone contacts a donor." /> : null}
        {requests.map((request, index) => (
          <View key={String(valueOf(request, 'id', 'ID') || index)} style={styles.card}>
            <View style={styles.listHeader}>
              <View style={styles.listMain}>
                <Text style={styles.listTitle}>{valueOf(request, 'requesterName', 'name')}</Text>
                <Text style={styles.listSubtitle}>{valueOf(request, 'requesterContactNumber', 'requesterPhone', 'contactNumber', 'ContactNumber')} · {valueOf(request, 'requesterEmail', 'email', 'EmailId')}</Text>
              </View>
              <View style={styles.bloodBadge}><Text style={styles.bloodBadgeText}>{valueOf(request, 'bloodGroup', 'BloodGroup')}</Text></View>
            </View>
            <Text style={styles.bodyText}>Donor: {valueOf(request, 'donorName', 'FullName')} · {valueOf(request, 'donorPhone', 'MobileNumber')}</Text>
            <Text style={styles.bodyText}>For: {valueOf(request, 'bloodRequirefor', 'bloodRequiredFor', 'BloodRequirefor') || 'Not specified'} · {valueOf(request, 'createdAt', 'applyDate', 'ApplyDate')}</Text>
            {valueOf(request, 'message', 'Message') ? <Text style={styles.bodyText}>{valueOf(request, 'message', 'Message')}</Text> : null}
          </View>
        ))}
      </>
    );
  }

  function renderAdminMore() {
    return (
      <>
        <SectionTitle eyebrow="ADMINISTRATION" title="More tools" />
        <MenuCard title="Blood groups" detail="Add and manage blood groups" onPress={() => navigate('admin-groups')} />
        <MenuCard title="Contact queries" detail="Review messages submitted on the website" onPress={() => navigate('admin-queries')} />
        <MenuCard title="Website and admin settings" detail="Update contact information, pages, and admin profile" onPress={() => navigate('admin-settings')} />
      </>
    );
  }

  function renderAdminGroups() {
    const groups = data['admin-groups']?.groups || [];
    return (
      <>
        <SectionTitle eyebrow="ADMINISTRATION" title="Blood groups" action={<Pressable onPress={reload}><Text style={styles.textAction}>Refresh</Text></Pressable>} />
        <View style={styles.card}>
          <Field label="New blood group" placeholder="For example, A+" value={newBloodGroup} onChangeText={setNewBloodGroup} autoCapitalize="characters" />
          <Button
            title="Add blood group"
            disabled={busy || !newBloodGroup.trim()}
            onPress={() => runAction(async () => {
              await apiRequest('admin/blood-groups', {
                method: 'POST',
                token: session.token,
                body: { bloodGroup: newBloodGroup.trim().toUpperCase() },
              });
              setNewBloodGroup('');
            }, 'Blood group added.')}
          />
        </View>
        {groups.map((group) => {
          const id = valueOf(group, 'id', 'ID');
          const name = typeof group === 'string' ? group : valueOf(group, 'bloodGroup', 'BloodGroup');
          return (
            <View key={String(id || name)} style={styles.listCard}>
              <View style={styles.bloodBadge}><Text style={styles.bloodBadgeText}>{name}</Text></View>
              <Text style={[styles.listTitle, styles.flex]}>{valueOf(group, 'createdAt', 'PostingDate')}</Text>
              <Pressable onPress={() => confirmAction('Delete blood group?', `Remove ${name} from the list? The server will reject deletion if donors still use it.`, () => runAction(() => apiRequest('admin/blood-groups/delete', { method: 'DELETE', token: session.token, params: { id } }), 'Blood group deleted.'))}>
                <Text style={styles.dangerAction}>Delete</Text>
              </Pressable>
            </View>
          );
        })}
      </>
    );
  }

  function renderAdminQueries() {
    const queries = data['admin-queries']?.queries || [];
    return (
      <>
        <SectionTitle eyebrow="ADMINISTRATION" title="Contact queries" action={<Pressable onPress={reload}><Text style={styles.textAction}>Refresh</Text></Pressable>} />
        {!busy && queries.length === 0 ? <EmptyState title="No contact queries" detail="Messages from the website appear here." /> : null}
        {queries.map((query, index) => {
          const id = valueOf(query, 'id', 'ID');
          const isRead = Number(valueOf(query, 'status', 'Status')) === 1;
          return (
            <View key={String(id || index)} style={styles.card}>
              <View style={styles.listHeader}>
                <Text style={styles.listTitle}>{valueOf(query, 'name')}</Text>
                <Text style={[styles.statusTag, isRead ? styles.statusDone : styles.statusOpen]}>{isRead ? 'Resolved' : 'New'}</Text>
              </View>
              <Text style={styles.listSubtitle}>{valueOf(query, 'email', 'EmailId')} · {valueOf(query, 'contactNumber', 'ContactNumber')}</Text>
              <Text style={styles.bodyText}>{valueOf(query, 'message', 'Message')}</Text>
              <View style={styles.adminActions}>
                {!isRead ? (
                  <Button title="Mark resolved" small disabled={busy} onPress={() => runAction(() => apiRequest('admin/contact-queries/read', {
                    method: 'PATCH',
                    token: session.token,
                    body: { id },
                  }), 'Query marked resolved.')} />
                ) : <Text style={styles.requestMetaText}>Already resolved</Text>}
                <Pressable onPress={() => confirmAction('Delete query?', 'This permanently removes the contact message.', () => runAction(() => apiRequest('admin/contact-queries/delete', { method: 'DELETE', token: session.token, params: { id } }), 'Query deleted.'))}>
                  <Text style={styles.dangerAction}>Delete</Text>
                </Pressable>
              </View>
            </View>
          );
        })}
      </>
    );
  }

  function renderAdminSettings() {
    const pages = data['admin-settings']?.pages || [];
    return (
      <>
        <SectionTitle eyebrow="ADMINISTRATION" title="Website settings" />
        <View style={styles.card}>
          <Text style={styles.formTitle}>Public contact details</Text>
          <Field label="Address" multiline value={contactFields.address || ''} onChangeText={(value) => updateForm(setContactFields, 'address', value)} />
          <Field label="Email" keyboardType="email-address" autoCapitalize="none" value={contactFields.email || ''} onChangeText={(value) => updateForm(setContactFields, 'email', value)} />
          <Field label="Phone" keyboardType="phone-pad" value={contactFields.contactNo || ''} onChangeText={(value) => updateForm(setContactFields, 'contactNo', value)} />
          <Button title="Save contact details" disabled={busy} onPress={() => runAction(() => apiRequest('admin/contact-info', {
            method: 'PUT',
            token: session.token,
            body: { ...contactFields, contactNumber: contactFields.contactNo },
          }), 'Contact details updated.')} />
        </View>
        <View style={styles.card}>
          <Text style={styles.formTitle}>Website page content</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {PAGE_TYPES.map((page) => (
              <Pressable key={page.type} onPress={() => {
                setSelectedPage(page.type);
                setPageDetail(pages.find((item) => item.type === page.type)?.detail || '');
              }} style={[styles.chip, selectedPage === page.type && styles.chipSelected]}>
                <Text style={[styles.chipText, selectedPage === page.type && styles.chipTextSelected]}>{page.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <Field label="Page content" multiline value={pageDetail} onChangeText={setPageDetail} />
          <Button title="Save page" secondary disabled={busy} onPress={() => runAction(() => apiRequest('admin/pages/update', {
            method: 'PUT',
            token: session.token,
            body: { type: selectedPage, detail: pageDetail },
          }), 'Page content updated.')} />
        </View>
        <View style={styles.card}>
          <Text style={styles.formTitle}>Admin profile</Text>
          <Field label="Admin name" value={adminProfileFields.adminName || ''} onChangeText={(value) => updateForm(setAdminProfileFields, 'adminName', value)} />
          <Field label="Mobile number" keyboardType="phone-pad" value={adminProfileFields.mobileNumber || ''} onChangeText={(value) => updateForm(setAdminProfileFields, 'mobileNumber', value)} />
          <Field label="Email" keyboardType="email-address" autoCapitalize="none" value={adminProfileFields.email || ''} onChangeText={(value) => updateForm(setAdminProfileFields, 'email', value)} />
          <Button title="Save admin profile" disabled={busy} onPress={() => runAction(() => apiRequest('admin/profile', {
            method: 'PUT',
            token: session.token,
            body: { ...adminProfileFields, name: adminProfileFields.adminName },
          }), 'Admin profile updated.')} />
        </View>
        <View style={styles.card}>
          <Text style={styles.formTitle}>Change admin password</Text>
          <Field label="Current password" secureTextEntry autoCapitalize="none" value={passwordFields.currentPassword} onChangeText={(value) => updateForm(setPasswordFields, 'currentPassword', value)} />
          <Field label="New password" secureTextEntry autoCapitalize="none" value={passwordFields.newPassword} onChangeText={(value) => updateForm(setPasswordFields, 'newPassword', value)} />
          <Button title="Update password" secondary disabled={busy} onPress={changePassword} />
        </View>
      </>
    );
  }

  let content;
  if (screen === 'home' && !isAdmin) content = renderHome();
  else if (screen === 'requests' && !isAdmin) content = renderRequests();
  else if (screen === 'profile' && !isAdmin) content = renderProfile();
  else if ((screen === 'aboutus' || screen === 'why-become-donor') && !isAdmin) content = renderPublicPage();
  else if (screen === 'dashboard' && isAdmin) content = renderDashboard();
  else if (screen === 'admin-donors' && isAdmin) content = renderAdminDonors();
  else if (screen === 'admin-add-donor' && isAdmin) content = renderAdminAddDonor();
  else if (screen === 'admin-requests' && isAdmin) content = renderAdminRequests();
  else if (screen === 'admin-more' && isAdmin) content = renderAdminMore();
  else if (screen === 'admin-groups' && isAdmin) content = renderAdminGroups();
  else if (screen === 'admin-queries' && isAdmin) content = renderAdminQueries();
  else if (screen === 'admin-settings' && isAdmin) content = renderAdminSettings();
  else content = <EmptyState title="Screen unavailable" detail="Choose a section from the navigation." />;

  const navItems = isAdmin
    ? [
        { screen: 'dashboard', label: 'Overview', symbol: '⌂' },
        { screen: 'admin-donors', label: 'Donors', symbol: '♥' },
        { screen: 'admin-requests', label: 'Requests', symbol: '≡' },
        { screen: 'admin-more', label: 'More', symbol: '•••' },
      ]
    : [
        { screen: 'home', label: 'Find', symbol: '⌕' },
        { screen: 'requests', label: 'Requests', symbol: '≡' },
        { screen: 'profile', label: 'Profile', symbol: '○' },
      ];
  const pageLinks = isAdmin
    ? [
        { screen: 'dashboard', title: 'Overview', detail: 'Dashboard totals and quick access' },
        { screen: 'admin-donors', title: 'Donors', detail: 'View and manage donor records' },
        { screen: 'admin-add-donor', title: 'Add donor', detail: 'Create a donor sign-in' },
        { screen: 'admin-requests', title: 'Blood requests', detail: 'Review requests from the website and app' },
        { screen: 'admin-more', title: 'More tools', detail: 'Additional administration pages' },
        { screen: 'admin-groups', title: 'Blood groups', detail: 'Manage listed blood groups' },
        { screen: 'admin-queries', title: 'Contact queries', detail: 'Review and resolve messages' },
        { screen: 'admin-settings', title: 'Website settings', detail: 'Contact details, pages, and admin profile' },
      ]
    : [
        { screen: 'home', title: 'Find donors', detail: 'Search active donors' },
        { screen: 'requests', title: 'My requests', detail: 'Review your blood requests' },
        { screen: 'profile', title: 'My profile', detail: 'Update your donor profile and password' },
        { screen: 'aboutus', title: 'About Us', detail: 'Learn about BBDMS and how it works' },
        { screen: 'why-become-donor', title: 'Why Become a Donor', detail: 'Learn about blood donation' },
      ];

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.appHeader}>
        <View style={styles.headerLeft}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open navigation menu"
            accessibilityState={{ expanded: navigationOpen }}
            onPress={() => setNavigationOpen(true)}
            style={({ pressed }) => [styles.menuButton, pressed && styles.pressed]}
          >
            <View style={styles.hamburgerLine} />
            <View style={styles.hamburgerLine} />
            <View style={styles.hamburgerLine} />
          </Pressable>
          <View style={styles.brand}>
            <View style={styles.brandMarkSmall}><Text style={styles.brandMarkTextSmall}>+</Text></View>
            <View>
              <Text style={styles.brandNameSmall}>BBDMS</Text>
              <Text style={styles.brandCaption}>{isAdmin ? 'ADMIN CONSOLE' : 'BLOOD DONOR NETWORK'}</Text>
            </View>
          </View>
        </View>
        <View style={styles.headerActions}>
          <Pressable accessibilityRole="button" onPress={signOut} style={styles.signOutButton}>
            <Text style={styles.signOutText}>Sign out</Text>
          </Pressable>
        </View>
      </View>
      <ScrollView
        contentContainerStyle={styles.screenContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {screen !== 'dashboard' && navigationHistory.length > 0 ? (
          <Pressable accessibilityRole="button" onPress={goBack} style={styles.backButton}>
            <Text style={styles.backButtonText}>‹ Back</Text>
          </Pressable>
        ) : null}
        {(error || notice) ? (
          <View style={[styles.feedback, error ? styles.feedbackError : styles.feedbackSuccess]}>
            <Text style={[styles.feedbackText, error ? styles.feedbackErrorText : styles.feedbackSuccessText]}>{error || notice}</Text>
            {error ? <Pressable onPress={reload}><Text style={styles.feedbackRetry}>Retry</Text></Pressable> : null}
          </View>
        ) : null}
        {content}
        {busy ? <ActivityIndicator color={COLORS.primary} style={styles.bottomLoader} /> : null}
      </ScrollView>
      <View style={styles.bottomNav}>
        {navItems.map((item) => (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: screen === item.screen }}
            key={item.screen}
            onPress={() => navigate(item.screen)}
            style={styles.navItem}
          >
            <Text style={[styles.navSymbol, screen === item.screen && styles.navSymbolActive]}>{item.symbol}</Text>
            <Text style={[styles.navLabel, screen === item.screen && styles.navLabelActive]}>{item.label}</Text>
          </Pressable>
        ))}
      </View>
      <Modal
        animationType="fade"
        onRequestClose={() => setNavigationOpen(false)}
        transparent
        visible={navigationOpen}
      >
        <View style={styles.navigationModalBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close page navigation"
            onPress={() => setNavigationOpen(false)}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.navigationModalCard}>
            <View style={styles.modalHeading}>
              <View>
                <Text style={styles.eyebrow}>BBDMS</Text>
                <Text style={styles.formTitle}>Go to a page</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close page navigation"
                onPress={() => setNavigationOpen(false)}
              >
                <Text style={styles.modalClose}>×</Text>
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              {pageLinks.map((page) => (
                <MenuCard
                  key={page.screen}
                  title={page.title}
                  detail={page.detail}
                  onPress={() => navigate(page.screen)}
                />
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
      <Modal
        animationType="slide"
        onRequestClose={() => setRequestDonor(null)}
        transparent
        visible={Boolean(requestDonor)}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeading}>
              <View>
                <Text style={styles.eyebrow}>CONTACT A DONOR</Text>
                <Text style={styles.formTitle}>{valueOf(requestDonor, 'name', 'fullName', 'FullName')}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close request form" onPress={() => setRequestDonor(null)}>
                <Text style={styles.modalClose}>×</Text>
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Field label="Your name" value={requestFields.name} onChangeText={(value) => updateForm(setRequestFields, 'name', value)} />
              <Field label="Email" keyboardType="email-address" autoCapitalize="none" value={requestFields.email} onChangeText={(value) => updateForm(setRequestFields, 'email', value)} />
              <Field label="Phone number" keyboardType="phone-pad" value={requestFields.contactNumber} onChangeText={(value) => updateForm(setRequestFields, 'contactNumber', value)} />
              <Field label="Blood required for" placeholder="For example, a family member" value={requestFields.bloodRequirefor} onChangeText={(value) => updateForm(setRequestFields, 'bloodRequirefor', value)} />
              <Field label="Message" multiline value={requestFields.message} onChangeText={(value) => updateForm(setRequestFields, 'message', value)} />
              <Text style={styles.privacyNote}>Your details will be shared with BBDMS to process this request.</Text>
              <Button title="Send request" disabled={busy} onPress={submitBloodRequest} />
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

function App() {
  return (
    <SafeAreaProvider>
      <BBDMSApp />
      {Platform.OS === 'android' ? <NavigationBar style="light" /> : null}
    </SafeAreaProvider>
  );
}

export default App;

function MenuCard({ title, detail, onPress }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.menuCard, pressed && styles.pressed]}>
      <View style={styles.menuCardCopy}>
        <Text style={styles.listTitle}>{title}</Text>
        <Text style={styles.listSubtitle}>{detail}</Text>
      </View>
      <Text style={styles.menuArrow}>›</Text>
    </Pressable>
  );
}

function EmptyState({ title, detail }) {
  return (
    <View style={styles.emptyState}>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyText}>{detail}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  loadingText: { color: COLORS.muted, fontSize: 13, marginTop: 12 },
  authContent: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 30 },
  authBrand: { flexDirection: 'row', alignItems: 'center', marginBottom: 22 },
  brand: { flexDirection: 'row', alignItems: 'center' },
  brandMark: { width: 42, height: 42, borderRadius: 14, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  brandMarkText: { color: '#FFFFFF', fontSize: 28, fontWeight: '700', lineHeight: 31 },
  brandName: { color: COLORS.ink, fontSize: 18, fontWeight: '800', letterSpacing: 0.5 },
  brandCaption: { color: COLORS.muted, fontSize: 9, fontWeight: '700', letterSpacing: 1.1, marginTop: 2 },
  authHero: { backgroundColor: COLORS.primary, borderRadius: 24, padding: 22, marginBottom: 18, overflow: 'hidden' },
  authHeroImage: { borderRadius: 24 },
  authHeroShade: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(24,8,11,0.48)' },
  eyebrowLight: { color: '#FFD9D5', fontSize: 10, fontWeight: '800', letterSpacing: 1.5, marginBottom: 12 },
  authTitle: { color: '#FFFFFF', fontSize: 29, fontWeight: '800', lineHeight: 35 },
  authSubtitle: { color: '#F8DDE0', fontSize: 13, lineHeight: 19, marginTop: 9 },
  card: { backgroundColor: COLORS.surface, borderRadius: 18, borderWidth: 1, borderColor: COLORS.line, padding: 16, marginBottom: 13 },
  roleRow: { flexDirection: 'row', borderRadius: 12, backgroundColor: COLORS.background, padding: 4, marginBottom: 17 },
  roleOption: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 10, borderRadius: 9 },
  roleOptionSelected: { backgroundColor: COLORS.surface },
  roleOptionText: { color: COLORS.muted, fontSize: 12, fontWeight: '700' },
  roleOptionTextSelected: { color: COLORS.primary },
  formTitle: { color: COLORS.ink, fontSize: 17, fontWeight: '800', marginBottom: 12 },
  fieldWrap: { marginBottom: 13 },
  fieldLabel: { color: '#5D5350', fontSize: 11, fontWeight: '700', marginBottom: 6 },
  fieldHint: { color: COLORS.muted, fontSize: 9, lineHeight: 13, marginTop: 1 },
  readOnlyField: { minHeight: 45, borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, backgroundColor: '#F6F1EE', color: COLORS.muted, fontSize: 13, paddingHorizontal: 12, paddingVertical: 13 },
  input: { minHeight: 45, borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, backgroundColor: '#FFFEFD', color: COLORS.ink, fontSize: 13, paddingHorizontal: 12, paddingVertical: 10 },
  multilineInput: { minHeight: 82, textAlignVertical: 'top' },
  inlineFields: { flexDirection: 'row', marginHorizontal: -5 },
  inlineField: { flex: 1, marginHorizontal: 5 },
  button: { minHeight: 46, borderRadius: 13, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 11, marginTop: 3 },
  buttonSecondary: { backgroundColor: COLORS.pale, borderWidth: 1, borderColor: '#F1D8D5' },
  buttonSmall: { minHeight: 34, borderRadius: 10, paddingHorizontal: 11, paddingVertical: 8, marginTop: 0 },
  buttonDisabled: { opacity: 0.55 },
  buttonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  buttonSecondaryText: { color: COLORS.primary },
  buttonSmallText: { fontSize: 10 },
  pressed: { opacity: 0.8 },
  authSwitch: { paddingVertical: 15, alignItems: 'center' },
  authSwitchText: { color: COLORS.primary, fontSize: 12, fontWeight: '700' },
  resetInstruction: { color: COLORS.muted, fontSize: 11, lineHeight: 16, marginBottom: 13 },
  authSuccess: { color: COLORS.green, fontSize: 12, lineHeight: 17, marginBottom: 12 },
  authFootnote: { color: COLORS.muted, fontSize: 10, lineHeight: 15, textAlign: 'center', marginTop: 12, paddingHorizontal: 12 },
  setupText: { color: '#8A5E25', backgroundColor: '#FFF6E8', borderRadius: 10, padding: 10, fontSize: 11, lineHeight: 16, marginBottom: 12 },
  errorText: { color: '#A52434', fontSize: 12, lineHeight: 17, marginBottom: 12 },
  appHeader: { minHeight: 66, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 19 },
  brandMarkSmall: { width: 36, height: 36, borderRadius: 12, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center', marginRight: 9 },
  brandMarkTextSmall: { color: '#FFFFFF', fontSize: 24, fontWeight: '700', lineHeight: 27 },
  brandNameSmall: { color: COLORS.ink, fontSize: 15, fontWeight: '800', letterSpacing: 0.4 },
  headerLeft: { flexDirection: 'row', alignItems: 'center' },
  signOutButton: { backgroundColor: '#F0E7E4', borderRadius: 11, paddingHorizontal: 12, paddingVertical: 9 },
  signOutText: { color: '#9E2636', fontSize: 11, fontWeight: '700' },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  menuButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surface, borderRadius: 12, marginRight: 7, borderWidth: 1, borderColor: COLORS.line },
  hamburgerLine: { width: 18, height: 2, borderRadius: 1, backgroundColor: COLORS.ink, marginVertical: 2 },
  backButton: { alignSelf: 'flex-start', backgroundColor: COLORS.surface, borderColor: COLORS.line, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 12 },
  backButtonText: { color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  screenContent: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 25 },
  feedback: { borderRadius: 12, padding: 12, marginBottom: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  feedbackError: { backgroundColor: '#FDE9E7' },
  feedbackSuccess: { backgroundColor: '#E8F4EC' },
  feedbackText: { flex: 1, fontSize: 11, lineHeight: 16 },
  feedbackErrorText: { color: '#922537' },
  feedbackSuccessText: { color: '#28653F' },
  feedbackRetry: { color: COLORS.primary, fontSize: 11, fontWeight: '800', marginLeft: 9 },
  heroCarousel: { height: 218, borderRadius: 24, marginBottom: 27, overflow: 'hidden', backgroundColor: COLORS.primary },
  heroSlide: { height: 218, justifyContent: 'flex-end', padding: 22, overflow: 'hidden' },
  heroImage: { borderRadius: 24 },
  heroImageShade: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(20,8,10,0.43)' },
  heroIndicators: { position: 'absolute', top: 15, right: 16, flexDirection: 'row', alignItems: 'center' },
  heroIndicator: { width: 7, height: 7, borderRadius: 4, marginHorizontal: 3, backgroundColor: 'rgba(255,255,255,0.5)' },
  heroIndicatorActive: { width: 18, backgroundColor: '#FFFFFF' },
  heroEyebrow: { color: '#FFD9D5', fontSize: 9, fontWeight: '800', letterSpacing: 1.5, marginBottom: 12 },
  heroTitle: { color: '#FFFFFF', fontSize: 26, fontWeight: '800', lineHeight: 32 },
  heroDescription: { color: '#F8DDE0', fontSize: 12, lineHeight: 18, marginTop: 8, maxWidth: 250 },
  liveBadge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.13)', borderRadius: 20, paddingHorizontal: 10, paddingVertical: 7, marginTop: 16 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#9EE0AC', marginRight: 7 },
  liveBadgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '700' },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 13, marginBottom: 13 },
  eyebrow: { color: '#A52B3B', fontSize: 9, fontWeight: '800', letterSpacing: 1.5, marginBottom: 5 },
  sectionTitle: { color: COLORS.ink, fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  textAction: { color: COLORS.primary, fontSize: 11, fontWeight: '800', paddingVertical: 5 },
  chipRow: { paddingTop: 2, paddingBottom: 3 },
  chip: { minWidth: 42, height: 35, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 11, marginRight: 7, borderRadius: 11, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: COLORS.line },
  chipSelected: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { color: '#6E6562', fontSize: 11, fontWeight: '700' },
  chipTextSelected: { color: '#FFFFFF' },
  inlineLoader: { marginVertical: 25 },
  listCard: { minHeight: 70, flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface, borderRadius: 16, borderWidth: 1, borderColor: COLORS.line, paddingHorizontal: 11, paddingVertical: 10, marginBottom: 9 },
  avatar: { width: 46, height: 46, borderRadius: 13, backgroundColor: '#F5E5E2', overflow: 'hidden', marginRight: 10 },
  avatarImage: { width: '100%', height: '100%' },
  listMain: { flex: 1, marginRight: 7 },
  listTitle: { color: '#302725', fontSize: 12, fontWeight: '800', marginBottom: 4 },
  listSubtitle: { color: COLORS.muted, fontSize: 9, lineHeight: 14 },
  bloodBadge: { minWidth: 35, height: 35, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.pale, marginRight: 8, paddingHorizontal: 5 },
  bloodBadgeText: { color: COLORS.primary, fontSize: 10, fontWeight: '800' },
  privacyNote: { color: '#978D89', fontSize: 10, lineHeight: 15, textAlign: 'center', marginTop: 9, marginBottom: 8 },
  emptyState: { padding: 22, backgroundColor: COLORS.surface, borderRadius: 16, borderWidth: 1, borderColor: COLORS.line, alignItems: 'center', marginBottom: 12 },
  emptyTitle: { color: '#302725', fontSize: 13, fontWeight: '800', marginBottom: 5 },
  emptyText: { color: COLORS.muted, fontSize: 11, lineHeight: 16, textAlign: 'center' },
  requestMeta: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12, marginBottom: 7 },
  requestMetaText: { color: COLORS.muted, fontSize: 9 },
  bodyText: { color: '#6E6562', fontSize: 11, lineHeight: 16, marginTop: 7 },
  pageContentText: { color: '#6E6562', fontSize: 13, lineHeight: 21 },
  adminHero: { backgroundColor: '#342729', borderRadius: 22, padding: 20, marginBottom: 20 },
  adminWelcome: { color: '#FFFFFF', fontSize: 22, fontWeight: '800', marginBottom: 6 },
  adminDescription: { color: '#D5C9C6', fontSize: 11, lineHeight: 16 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5, marginBottom: 13 },
  statCard: { width: '47%', flexGrow: 1, backgroundColor: COLORS.surface, borderRadius: 16, borderWidth: 1, borderColor: COLORS.line, padding: 15, margin: 4 },
  statValue: { color: COLORS.primary, fontSize: 23, fontWeight: '800', marginBottom: 4 },
  statLabel: { color: COLORS.muted, fontSize: 10, fontWeight: '600' },
  menuGrid: { marginBottom: 14 },
  menuCard: { minHeight: 68, flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.line, borderRadius: 15, paddingHorizontal: 15, paddingVertical: 13, marginBottom: 9 },
  menuCardCopy: { flex: 1 },
  menuArrow: { color: COLORS.primary, fontSize: 25, fontWeight: '500', marginLeft: 10 },
  listHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 5 },
  adminActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 13 },
  dangerAction: { color: '#A52434', fontSize: 11, fontWeight: '800', paddingVertical: 8, paddingHorizontal: 5 },
  statusTag: { fontSize: 9, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, overflow: 'hidden' },
  statusDone: { backgroundColor: '#E7F2EA', color: COLORS.green },
  statusOpen: { backgroundColor: '#FFF0E1', color: '#915719' },
  bottomNav: { minHeight: 63, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', backgroundColor: COLORS.surface, borderTopWidth: 1, borderTopColor: COLORS.line, paddingHorizontal: 8 },
  navItem: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 7 },
  navSymbol: { color: '#9A908D', fontSize: 17, fontWeight: '700', marginBottom: 3 },
  navSymbolActive: { color: COLORS.primary },
  navLabel: { color: '#9A908D', fontSize: 9, fontWeight: '600' },
  navLabelActive: { color: COLORS.primary, fontWeight: '800' },
  bottomLoader: { marginVertical: 10 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(31,23,22,0.45)' },
  modalCard: { maxHeight: '90%', backgroundColor: COLORS.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 20, paddingHorizontal: 20, paddingBottom: 26 },
  navigationModalBackdrop: { flex: 1, justifyContent: 'center', backgroundColor: 'rgba(31,23,22,0.45)', paddingHorizontal: 20 },
  navigationModalCard: { maxHeight: '85%', backgroundColor: COLORS.background, borderRadius: 24, paddingTop: 20, paddingHorizontal: 18, paddingBottom: 12 },
  modalHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 9 },
  modalClose: { color: COLORS.muted, fontSize: 30, lineHeight: 32, paddingHorizontal: 4 },
});
