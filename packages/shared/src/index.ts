export type HealthResponse =
  { status: 'ok'; database: 'connected' } | { status: 'unavailable'; database: 'unreachable' };

export interface AuthenticatedUser {
  id: string;
}

export interface ApiError {
  error: 'authentication_required' | 'authentication_unavailable' | 'not_found' | 'internal_error';
}

export interface SocketHandshakeAuth {
  token: string;
}

export interface ClientToServerEvents {
  'session:identify': (acknowledge: (user: AuthenticatedUser) => void) => void;
}

export interface ServerToClientEvents {
  'tracking:changed': () => void;
  'session:ready': (user: AuthenticatedUser) => void;
}

export interface Profile {
  name: string | null;
  phone: string | null;
}

export interface Journey {
  id: string;
  name: string;
  endsAt: string;
}

export interface Invitation {
  id: string;
  email: string;
  emergency: boolean;
  acceptBy: string;
  journey: Journey | null;
}

export interface Contact extends Invitation {
  member: Profile | null;
}

export interface Connection extends Invitation {
  live: LiveSession | null;
  incidents: Incident[];
  accepted: boolean;
  hiveName: string;
  owner: Profile;
  ownerEmail: string;
}

export interface QuickShare {
  id: string;
  endsAt: string | null;
  invitationId: string;
  outgoing: boolean;
  name: string;
  email: string;
  point: LocationPing;
  points: LocationPing[];
}
export interface Circle {
  quick: QuickShare[];
  links: {
    code?: string;
    until?: string;
    peers: { id: string; email: string; name: string; until?: string }[];
    requests: { id: string; mine: boolean; hive: string; name: string; email: string }[];
  };
  serverTime: string;
  pinsSet: boolean;
  incidents: Incident[];
  sharing: (LiveSession & { invitationIds: string[] }) | null;
  profile: Profile;
  hive: {
    name: string;
    invitations: Contact[];
    journeys: Journey[];
  } | null;
  connections: Connection[];
}

export type InvitationInput = {
  email: string;
  emergency: boolean;
  journey: null | { id: string } | { name: string; hours: number };
};

export interface LocationPing {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  speed: number | null;
  capturedAt: string;
}

export interface LiveSession {
  id: string;
  journeyName: string | null;
  plan: Route | null;
  progress?: number;
  dueAt: string | null;
  confirmedAt: string | null;
  reason: string | null;
  interval: number | null;
  events: TimelineEvent[];
  startedAt: string;
  endsAt: string;
  heartbeatAt: string | null;
  battery: number | null;
  points: LocationPing[];
}

export interface SharingOptions {
  invitationIds: string[];
  minutes: number;
  plan: Route | null;
  interval: number | null;
  journeyId: string | null;
}

export interface UploadGrant {
  id: string;
  uploadToken: string;
  startedAt: string;
  endsAt: string;
}

export type Coordinate = [number, number]; // latitude, longitude
export type Place = { name: string; at: Coordinate };
export interface Route {
  name: string;
  mode: 'Walk' | 'Cycle' | 'Drive';
  path: Coordinate[];
  metres: number;
  seconds: number;
  eta?: string;
}

export type TimelineEvent = { at: string; text: string; acknowledgedBy?: string };
export interface Incident {
  id: string;
  cause: string;
  warningUntil: string | null;
  createdAt: string;
  resolvedAt: string | null;
  confirmedAt: string | null;
  events: TimelineEvent[];
  snapshot: { point: LocationPing; trail?: LocationPing[]; battery: number | null } | null;
}

export interface DemoFrame {
  warning?: { id: string; cause: string; urgent: boolean; self: boolean; contact: boolean };
  other?: DemoFrame;
  origin?: string;
  destination?: string;
  person: string;
  peer: string;
  scene: string;
  progress: number;
  elapsed: string;
  status: string;
  traveller: string;
  incoming: string;
  mine: LocationPing[];
  path: Coordinate[];
  points: LocationPing[];
}
