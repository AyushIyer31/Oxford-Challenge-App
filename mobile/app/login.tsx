import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { useAuth } from '../src/state/AuthContext';
import { ApiError } from '../src/api/client';
import { color, radius, space, type } from '../src/theme';
import { Button, Card } from '../src/components/core';

/** Word-mark: a membrane ring intercepting a fibre stream. */
function Mark() {
  return (
    <Svg width={56} height={56} viewBox="0 0 56 56">
      <Path d="M4 28 H22" stroke={color.fibre} strokeWidth={2.5} strokeLinecap="round" />
      <Path d="M4 20 H18" stroke={color.fibre} strokeWidth={2.5} strokeLinecap="round" opacity={0.6} />
      <Path d="M4 36 H18" stroke={color.fibre} strokeWidth={2.5} strokeLinecap="round" opacity={0.6} />
      <Circle cx={32} cy={28} r={12} stroke={color.water} strokeWidth={2.5} fill="none" />
      <Circle cx={32} cy={28} r={5} fill={color.water} />
      <Path d="M46 28 H52" stroke={color.water} strokeWidth={2.5} strokeLinecap="round" />
    </Svg>
  );
}

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      await login(email.trim().toLowerCase(), password);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 401
          ? 'Email or password is incorrect.'
          : err instanceof ApiError && err.status === 0
            ? err.message
            : 'Sign-in failed. Please try again.',
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.page }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, justifyContent: 'center', padding: space(5) }}
      >
        <View style={{ alignItems: 'flex-start', marginBottom: space(8), gap: space(3) }}>
          <Mark />
          <View>
            <Text style={type.hero}>SymbioOS</Text>
            <Text style={[type.bodySecondary, { marginTop: space(1) }]}>
              Microplastic Demand Response for commercial laundry
            </Text>
          </View>
        </View>

        <Card style={{ gap: space(3) }}>
          <View style={{ gap: space(1) }}>
            <Text style={type.label}>Email</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              placeholder="manager@symbioos.dev"
              placeholderTextColor={color.inkMuted}
              style={styles.input}
              accessibilityLabel="Email"
            />
          </View>
          <View style={{ gap: space(1) }}>
            <Text style={type.label}>Password</Text>
            <TextInput
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="••••••••"
              placeholderTextColor={color.inkMuted}
              style={styles.input}
              accessibilityLabel="Password"
              onSubmitEditing={submit}
            />
          </View>
          {error ? <Text style={[type.small, { color: color.critical }]}>{error}</Text> : null}
          <Button title="Sign in" onPress={submit} pending={pending} subtitle="Signing in…" disabled={!email || !password} />
        </Card>

        <Text style={[type.micro, { marginTop: space(4), textAlign: 'center' }]}>
          Pilot roles: manager@ / operator@ / viewer@symbioos.dev
        </Text>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  input: {
    backgroundColor: color.overlay,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.hairlineStrong,
    color: color.ink,
    paddingHorizontal: space(3),
    paddingVertical: space(3),
    fontSize: 16,
    minHeight: 48,
  },
});
