export type HealthResponse =
  | { status: 'ok'; database: 'connected' }
  | { status: 'unavailable'; database: 'unreachable' };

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
  'session:ready': (user: AuthenticatedUser) => void;
}
