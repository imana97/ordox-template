import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';

export default function PlaceholderScreen() {
  return (
    <View style={styles.container}>
      <Text variant="headlineMedium">Welcome to Your App</Text>
      <Text variant="bodyMedium" style={styles.text}>
        This app is managed by Ordox.{'\n'}
        Screens will appear here once you start building.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  text: {
    marginTop: 10,
    textAlign: 'center',
    opacity: 0.6,
  },
});

