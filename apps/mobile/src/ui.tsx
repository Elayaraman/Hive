import { Feather } from '@expo/vector-icons';
import { createContext, useContext, type ComponentProps, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { Coordinate, LocationPing } from '@hive/shared';
import { client } from './device';

export const ink = '#132e38';
export const gold = '#ffce54';
export type IconName = ComponentProps<typeof Feather>['name'];
export function Icon({ name, color = ink, size = 20 }: { name: IconName; color?: string; size?: number }) {
  return <Feather name={name} size={size} color={color} />;
}
export function Button({
  title,
  onPress,
  primary,
  danger,
  icon,
}: {
  title: string;
  onPress: () => void;
  primary?: boolean;
  danger?: boolean;
  icon?: IconName;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        primary && s.primary,
        danger && { backgroundColor: '#ffefed' },
        pressed && { opacity: 0.7 },
      ]}
    >
      {icon && <Icon name={icon} color={danger ? '#b72c38' : ink} />}
      <Text style={[s.action, danger && s.danger]}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={s.field}>
      <Text style={s.label}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor="#687780" style={s.input} {...props} />
    </View>
  );
}

export function Tile({
  title,
  description,
  icon,
  onPress,
  accent,
}: {
  title: string;
  description: string;
  icon: IconName;
  onPress: () => void;
  accent?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[s.card, s.row, accent && { backgroundColor: ink, borderColor: ink }]}
    >
      <View style={[s.tileIcon, accent && { backgroundColor: gold }]}>
        <Icon name={icon} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[s.name, accent && { color: 'white' }]}>{title}</Text>
        <Text style={[s.small, accent && { color: '#d1e2e6' }]}>{description}</Text>
      </View>
      <Icon name="arrow-up-right" color={accent ? gold : ink} />
    </Pressable>
  );
}

export const DemoOverride = createContext(false);
export function MapView({
  path,
  points,
  height = 220,
  center,
  onPick,
  demo,
  mine,
  incident,
}: {
  path?: Coordinate[];
  points?: LocationPing[];
  incident?: boolean;
  mine?: LocationPing[];
  demo?: boolean;
  height?: number;
  center?: Coordinate;
  onPick?: (p: Coordinate) => void;
}) {
  const web = useRef<WebView>(null);
  const url = client.apiUrl + '/map/' + (demo ? '?demo' : '?live');
  const payload = JSON.stringify({ path, points, mine, center, pick: !!onPick });
  function send() {
    web.current?.postMessage(payload);
  }
  const override = useContext(DemoOverride);
  useEffect(send, [payload]);
  if (override && !demo && !incident && !onPick) return null;
  return (
    <View style={{ height, borderRadius: 18, overflow: 'hidden' }}>
      <WebView
        ref={web}
        source={{ uri: url }}
        onLoadEnd={send}
        nestedScrollEnabled
        onMessage={(e) => {
          if (!onPick) return;
          try {
            const { picked } = JSON.parse(e.nativeEvent.data);
            if (
              Array.isArray(picked) &&
              picked.length === 2 &&
              picked.every(Number.isFinite) &&
              Math.abs(picked[0]) <= 90 &&
              Math.abs(picked[1]) <= 180
            )
              onPick(picked as Coordinate);
          } catch {}
        }}
        onShouldStartLoadWithRequest={(r) => r.url === url}
      />
    </View>
  );
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f4f6f5' },
  body: { gap: 16, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 36 },
  title: { color: ink, fontWeight: '800', letterSpacing: -1.1, fontSize: 31 },
  heading: { color: ink, fontWeight: '700', fontSize: 22, letterSpacing: -0.45, marginTop: 5 },
  name: { color: ink, fontWeight: '700', fontSize: 18, letterSpacing: -0.35 },
  text: { color: '#52666e', fontSize: 16, lineHeight: 23 },
  small: { color: '#536971', fontSize: 14, lineHeight: 20 },
  label: { color: ink, fontSize: 15, fontWeight: '600' },
  field: { gap: 8 },
  input: {
    paddingHorizontal: 15,
    minHeight: 53,
    fontSize: 17,
    backgroundColor: 'white',
    color: ink,
    borderWidth: 1,
    borderRadius: 14,
    borderColor: '#b4c1c5',
  },
  button: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 9,
    backgroundColor: '#e4ebea',
    borderRadius: 16,
    paddingHorizontal: 13,
    minHeight: 48,
    justifyContent: 'center',
  },
  primary: { backgroundColor: gold, minHeight: 54 },
  action: { fontWeight: '700', fontSize: 16, color: ink, flexShrink: 1 },
  danger: { color: '#b72c38' },
  error: { color: '#942336', backgroundColor: '#ffebeb', padding: 14 },
  row: { flexDirection: 'row', gap: 12, justifyContent: 'space-between', alignItems: 'center' },
  card: {
    backgroundColor: '#fff',
    borderRadius: 22,
    padding: 18,
    gap: 9,
    borderColor: '#dfe6e5',
    borderWidth: 1,
  },
  tileIcon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 15,
    backgroundColor: '#e5eef1',
  },
  choice: { borderRadius: 14, padding: 15, borderColor: '#bdc9ce', borderWidth: 1, backgroundColor: 'white' },
  selected: { borderColor: '#255d66', backgroundColor: '#d8f0ea' },
  line: { height: 1, backgroundColor: '#e5eae9' },
});
