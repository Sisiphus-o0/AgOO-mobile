import { Ionicons } from '@react-native-vector-icons/ionicons';
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

type Props = {
  busy: boolean;
  error?: string | null;
  onUnlock: () => void;
  onUseAnotherAccount: () => void;
};

export default function LockScreen({ busy, error, onUnlock, onUseAnotherAccount }: Props) {
  return (
    <View style={styles.container}>
      <Ionicons name="lock-closed" size={48} color="#374151" style={styles.icon} />
      <Text style={styles.title}>agOO verrouillé</Text>
      {error && <Text style={styles.error}>{error}</Text>}
      <TouchableOpacity style={styles.button} onPress={onUnlock} disabled={busy}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Déverrouiller</Text>}
      </TouchableOpacity>
      <TouchableOpacity onPress={onUseAnotherAccount} disabled={busy}>
        <Text style={styles.link}>Utiliser un autre compte</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  icon: { marginBottom: 16 },
  title: { fontSize: 20, fontWeight: '700', marginBottom: 24 },
  error: { color: '#dc2626', marginBottom: 16, textAlign: 'center' },
  button: {
    backgroundColor: '#2563eb',
    borderRadius: 8,
    paddingVertical: 14,
    paddingHorizontal: 32,
    alignItems: 'center',
    marginBottom: 16,
  },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  link: { color: '#2563eb' },
});
