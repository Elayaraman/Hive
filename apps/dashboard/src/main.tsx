import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { HealthResponse } from '@hive/shared';
import './styles.css';

function Dashboard() {
  const [status, setStatus] = useState('Checking API connection…');

  useEffect(() => {
    const controller = new AbortController();
    const apiUrl = import.meta.env.VITE_API_URL || 'http://127.0.0.1:3000';
    fetch(new URL('/api/health', apiUrl), { signal: controller.signal })
      .then(async (response) => {
        const health: HealthResponse = await response.json();
        setStatus(response.ok && health.status === 'ok'
          ? 'API and database connected.'
          : 'API or database unavailable.');
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('Could not reach the API.');
      });
    return () => controller.abort();
  }, []);

  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-3xl font-semibold">HIVE Contact Dashboard</h1>
      <p className="mt-4 text-slate-600" role="status">{status}</p>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Dashboard />);
