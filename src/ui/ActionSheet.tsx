import { Ionicons } from '@react-native-vector-icons/ionicons';
import React, { useRef, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts, makeStyles, radius, space, TOUCH, useTheme } from '../theme';
import type { IconName } from './Button';
import { useModalClosed } from './useModalClosed';

export type SheetAction = {
  // Identifiant si deux actions peuvent porter le même libellé.
  key?: string;
  label: string;
  icon: IconName;
  onPress: () => void;
  destructive?: boolean;
  hint?: string;
  // Choix actuel dans une liste d'options (coche à droite).
  selected?: boolean;
  // Visible mais pas encore possible (nom à corriger...).
  disabled?: boolean;
};

type Props = {
  visible: boolean;
  title?: string;
  subtitle?: string;
  leading?: ReactNode;
  // Contenu affiché entre l'en-tête et les actions (espace de stockage...).
  children?: ReactNode;
  actions: SheetAction[];
  // Bouton qui ferme la feuille (« Annuler » par défaut).
  cancelLabel?: string;
  onClose: () => void;
  // Feuille tout à fait fermée, et action choisie lancée.
  onClosed?: () => void;
  testID?: string;
};

// Feuille d'actions affichée en bas de l'écran. Remplace les menus faits
// avec Alert.alert : sur Android, une alerte n'affiche que 3 boutons au
// plus et ignore les suivants (le menu d'un fichier en a 4, « Annuler »
// disparaissait et le menu ne pouvait plus être fermé sans choisir une
// action). Ici : autant d'actions que nécessaire, un bouton Annuler, et
// fermeture en touchant à côté ou avec le bouton retour Android.
//
// Le composant doit rester monté (visible=false pour le fermer) : l'action
// choisie n'est lancée qu'une fois la feuille fermée, car sur iOS une
// alerte, un sélecteur ou une feuille de partage présentés pendant la
// fermeture d'une Modal ne s'affichent pas.
export default function ActionSheet({
  visible,
  title,
  subtitle,
  leading,
  children,
  actions,
  cancelLabel,
  onClose,
  onClosed,
  testID,
}: Props) {
  const pending = useRef<(() => void) | null>(null);

  const handleClosed = useModalClosed(visible, () => {
    const action = pending.current;
    pending.current = null;
    action?.();
    onClosed?.();
  });

  function choose(action: SheetAction) {
    pending.current = action.onPress;
    onClose();
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
      onDismiss={handleClosed}
    >
      <SafeAreaProvider>
        <Sheet
          title={title}
          subtitle={subtitle}
          leading={leading}
          actions={actions}
          cancelLabel={cancelLabel}
          onClose={onClose}
          onChoose={choose}
          testID={testID}
        >
          {children}
        </Sheet>
      </SafeAreaProvider>
    </Modal>
  );
}

function Sheet({
  title,
  subtitle,
  leading,
  children,
  actions,
  cancelLabel = 'Annuler',
  onClose,
  onChoose,
  testID,
}: Omit<Props, 'visible' | 'onClosed'> & { onChoose: (a: SheetAction) => void }) {
  const insets = useSafeAreaInsets();
  const { colors, type } = useTheme();
  const styles = useStyles();
  // Une feuille avec un champ (nom d'un dossier) remonte au-dessus du
  // clavier.
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.root}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Fermer"
      />
      <View
        testID={testID}
        style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, space.lg) }]}
      >
        <View style={styles.grabber} />
        {(title || leading) && (
          <View style={styles.header}>
            {leading}
            <View style={styles.headerText}>
              {title && (
                <Text style={type.bodyMedium} numberOfLines={2}>
                  {title}
                </Text>
              )}
              {subtitle && <Text style={type.meta}>{subtitle}</Text>}
            </View>
          </View>
        )}
        {children && <View style={styles.extra}>{children}</View>}
        <ScrollView style={styles.scroll} contentContainerStyle={styles.actions} bounces={false}>
          {actions.map((action) => {
            const tint = action.destructive ? colors.danger : colors.ink;
            return (
              <Pressable
                key={action.key ?? action.label}
                accessibilityRole={action.selected === undefined ? 'button' : 'radio'}
                // Libellé explicite : sinon le caractère de l'icône (police
                // d'icônes) serait lu avec lui.
                accessibilityLabel={action.label}
                accessibilityHint={action.hint}
                accessibilityState={{ selected: action.selected, disabled: action.disabled }}
                disabled={action.disabled}
                onPress={() => onChoose(action)}
                style={({ pressed }) => [
                  styles.action,
                  pressed && styles.actionPressed,
                  action.disabled && styles.actionDisabled,
                ]}
              >
                <Ionicons
                  name={action.icon}
                  size={22}
                  color={action.destructive ? colors.danger : colors.petrol}
                />
                <View style={styles.actionText}>
                  <Text style={[styles.actionLabel, { color: tint }]}>{action.label}</Text>
                  {action.hint && <Text style={type.meta}>{action.hint}</Text>}
                </View>
                {action.selected && <Ionicons name="checkmark" size={22} color={colors.petrol} />}
              </Pressable>
            );
          })}
        </ScrollView>
        <Pressable
          accessibilityRole="button"
          onPress={onClose}
          style={({ pressed }) => [styles.cancel, pressed && styles.cancelPressed]}
        >
          <Text style={styles.cancelLabel}>{cancelLabel}</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  root: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
  sheet: {
    maxHeight: '90%',
    backgroundColor: colors.paper,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingHorizontal: space.sm,
    paddingTop: space.sm,
  },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line,
    marginBottom: space.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    marginBottom: space.xs,
  },
  headerText: { flex: 1, gap: 2 },
  extra: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    marginBottom: space.xs,
  },
  // Longue liste (envois) : elle défile, le bouton Annuler reste visible.
  scroll: { flexGrow: 0, flexShrink: 1 },
  actions: { paddingVertical: space.xs },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    minHeight: TOUCH + 8,
    paddingHorizontal: space.md,
    borderRadius: radius.field,
  },
  actionPressed: { backgroundColor: colors.pressed },
  actionDisabled: { opacity: 0.4 },
  actionText: { flex: 1, paddingVertical: space.sm },
  actionLabel: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 },
  cancel: {
    minHeight: TOUCH + 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.field,
    marginTop: space.xs,
    backgroundColor: colors.mist,
  },
  cancelPressed: { backgroundColor: colors.pressed },
  cancelLabel: { fontFamily: fonts.semibold, fontSize: 16, color: colors.ink },
}));
