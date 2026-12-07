// Espace sur le serveur : une jauge pour le cache (où arrivent les
// envois avant l'archivage) et une pour le disque d'archive.
//
// Liste de jauges : pour chacune, le nom et le pourcentage, la barre en
// dessous (écran étroit), puis les chiffres. La couleur de la barre dit
// la gravité (action, puis ambre, puis rouge) sur un fond plus clair de la
// même teinte ; elle n'est jamais seule : un état « presque plein » ou
// « plein » est aussi écrit, avec une icône. Les textes gardent les
// couleurs de texte du thème.
import { Ionicons } from '@react-native-vector-icons/ionicons';
import React from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { formatBytes } from '../agoo';
import { meter, type Meter, type MeterLevel, type UsageState } from '../usage';
import { fonts, makeStyles, space, useTheme, type Palette } from '../theme';
import type { IconName } from './Button';

type Props = { state: UsageState };

export default function StorageSummary({ state }: Props) {
  const { colors, type } = useTheme();
  const styles = useStyles();

  let body: React.ReactNode;
  if (state.status === 'loading') {
    body = (
      <View style={styles.statusRow}>
        <ActivityIndicator size="small" color={colors.petrol} />
        <Text style={type.meta}>Chargement de l'espace…</Text>
      </View>
    );
  } else if (state.status === 'error') {
    body = <Text style={type.meta}>{`Espace indisponible : ${state.message}`}</Text>;
  } else {
    const { usage } = state;
    const cache = meter(usage.used, usage.total);
    const archive = meter(usage.usedArch, usage.totalArch);
    body = (
      <>
        <MeterRow
          name="Cache"
          about="Tes envois y attendent l'archivage."
          icon="server-outline"
          meter={cache}
          fullWarning="Plein : les prochains envois risquent d'être refusés."
        />
        {archive && (
          <MeterRow
            name="Archive"
            about="Disque SSD des fichiers archivés."
            icon="archive-outline"
            meter={archive}
            fullWarning="Plein : l'archivage risque d'échouer."
          />
        )}
      </>
    );
  }

  return (
    <View style={styles.wrap}>
      <Text style={type.label} accessibilityRole="header">
        Espace sur le serveur
      </Text>
      {body}
    </View>
  );
}

function fillColor(colors: Palette, level: MeterLevel): { fill: string; track: string } {
  if (level === 'full') return { fill: colors.danger, track: colors.dangerTint };
  if (level === 'high') return { fill: colors.amber, track: colors.amberTint };
  return { fill: colors.petrol, track: colors.petrolTint };
}

function MeterRow({
  name,
  about,
  icon,
  meter: m,
  fullWarning,
}: {
  name: string;
  about: string;
  icon: IconName;
  meter: Meter | null;
  fullWarning: string;
}) {
  const { colors, type } = useTheme();
  const styles = useStyles();

  if (!m) {
    return (
      <View style={styles.row}>
        <View style={styles.titleRow}>
          <Ionicons name={icon} size={18} color={colors.petrol} />
          <Text style={[type.bodyMedium, styles.name]}>{name}</Text>
        </View>
        <Text style={type.meta}>Espace non communiqué par le serveur.</Text>
      </View>
    );
  }

  const { fill, track } = fillColor(colors, m.level);
  const figures = `${formatBytes(m.used)} utilisés sur ${formatBytes(m.total)} · ${formatBytes(m.free)} libres`;
  // Une part non nulle reste visible, même minuscule.
  const width = m.used > 0 ? `${Math.max(m.fraction * 100, 2)}%` : '0%';
  const warning = m.level === 'full' ? fullWarning : m.level === 'high' ? 'Presque plein.' : null;

  return (
    <View
      style={styles.row}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={name}
      accessibilityValue={{
        min: 0,
        max: 100,
        now: m.percent,
        text: `${m.percent} %, ${figures}${warning ? `. ${warning}` : ''}`,
      }}
    >
      <View style={styles.titleRow}>
        <Ionicons name={icon} size={18} color={colors.petrol} />
        <Text style={[type.bodyMedium, styles.name]}>{name}</Text>
        <Text style={[type.bodyMedium, styles.percent]}>{`${m.percent} %`}</Text>
      </View>
      <View style={[styles.track, { backgroundColor: track }]}>
        <View style={[styles.fill, { width: width as `${number}%`, backgroundColor: fill }]} />
      </View>
      <Text style={type.meta}>{figures}</Text>
      {warning ? (
        <View style={styles.warningRow}>
          <Ionicons
            name={m.level === 'full' ? 'alert-circle' : 'warning-outline'}
            size={16}
            color={m.level === 'full' ? colors.danger : colors.amber}
          />
          <Text style={[type.meta, styles.warningText]}>{warning}</Text>
        </View>
      ) : (
        <Text style={type.meta}>{about}</Text>
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: {
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    paddingBottom: space.md,
    gap: space.md,
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  row: { gap: 6 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { flex: 1 },
  percent: { fontVariant: ['tabular-nums'] },
  // Barre fine, extrémités arrondies : une jauge sans axe.
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  warningRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  warningText: { flex: 1, color: colors.ink, fontFamily: fonts.medium },
}));
