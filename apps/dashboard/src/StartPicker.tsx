import { useEffect, useRef, useState } from 'react';
import { LocateFixed, MapPin, Search, X } from 'lucide-react';
import type { Coordinate } from '@hive/shared';
import type { Start } from './simulation';

type Result = { geometry: { coordinates: Coordinate }; properties: Record<string, string> };
export function StartPicker({
  initial,
  mapPage,
  apply,
  close,
  kind,
}: {
  kind: string;
  initial?: Start;
  mapPage: string;
  apply: (start?: Start) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    frame = useRef<HTMLIFrameElement>(null);
  const [center, setCenter] = useState(initial?.at);
  const [pin, setPin] = useState(initial);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Start[]>([]);
  const [status, setStatus] = useState('');
  const revision = useRef(0);
  function choose(start: Start, pan = true) {
    revision.current++;
    setQuery('');
    setStatus('');
    setResults([]);
    setPin(start);
    if (pan) setCenter(start.at);
  }
  function locate() {
    if (!navigator.geolocation) return setStatus('Location unavailable. Search or tap the map.');
    setQuery('');
    setResults([]);
    setStatus('Finding your location…');
    const task = ++revision.current;
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (task === revision.current)
          choose({ at: [coords.latitude, coords.longitude], label: 'Current location' });
      },
      () => {
        if (task === revision.current) setStatus('Location unavailable. Search or tap the map.');
      },
      { maximumAge: 15000, timeout: 10000, enableHighAccuracy: true },
    );
  }
  useEffect(() => {
    if (query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: query.trim(), limit: '5' });
        const response = await fetch('https://photon.komoot.io/api/?' + params, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(9000)]),
        });
        if (!response.ok) throw new Error();
        const rows: Start[] = (await response.json()).features.map(({ geometry, properties: p }: Result) => ({
          at: [geometry.coordinates[1], geometry.coordinates[0]],
          label: [
            ...new Set([p.name, p.housenumber, p.street, p.city, p.state, p.country].filter(Boolean)),
          ].join(', '),
        }));
        if (!controller.signal.aborted) {
          setResults(rows);
          setStatus(rows.length ? '' : 'No matches. Try a nearby landmark or tap the map.');
        }
      } catch {
        if (!controller.signal.aborted) setStatus('Search unavailable. Tap the map or use your location.');
      }
    }, 650);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query]);
  function send() {
    frame.current?.contentWindow?.postMessage({ pick: true, center }, location.origin);
  }
  useEffect(send, [center]);
  useEffect(() => {
    dialog.current?.showModal();
    function handle(e: MessageEvent) {
      if (e.source !== frame.current?.contentWindow || e.origin !== location.origin) return;
      const at = e.data?.picked;
      if (Array.isArray(at) && at.length === 2 && at.every(Number.isFinite))
        choose({ at: at as Coordinate, label: 'Dropped pin' }, false);
    }
    window.addEventListener('message', handle);
    return () => window.removeEventListener('message', handle);
  }, []);
  return (
    <dialog className="sb-picker" ref={dialog} onCancel={close} aria-label={'Choose ' + kind}>
      <div className="between">
        <h2>Choose {kind}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      <div className="place-search">
        <Search size={19} />
        <input
          type="search"
          aria-label="Search places"
          placeholder="Search a place or address"
          maxLength={150}
          value={query}
          onChange={(e) => {
            revision.current++;
            setQuery(e.target.value);
            setResults([]);
            setStatus(e.target.value.trim().length >= 2 ? 'Searching…' : '');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && results[0]) choose(results[0]);
          }}
        />
        {results.length > 0 && (
          <div className="place-results">
            {results.map((r, i) => (
              <button key={i} onClick={() => choose(r)}>
                <MapPin size={17} />
                {r.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="pick-map">
        <iframe title="Pick a starting point" ref={frame} srcDoc={mapPage} onLoad={send} />
        <button className="outline" onClick={locate}>
          <LocateFixed size={18} />
          Use current location
        </button>
      </div>
      <p role="status">{status || (pin?.label ?? 'Tap the map to drop a pin. Drag to adjust.')}</p>
      <div className="sb-actions">
        <button
          className="primary"
          disabled={!pin || !!query.trim() || Math.abs(pin.at[0]) > 85}
          onClick={() => {
            if (
              pin?.label !== 'Current location' ||
              confirm('Use your exact location in the local demo and route lookup?')
            )
              apply(pin);
          }}
        >
          Use this {kind}
        </button>
        <button onClick={() => apply(undefined)}>Reset {kind}</button>
      </div>
      <p className="map-note">
        Confirmed points appear in local Hive demos. Search uses Photon, streets use OpenStreetMap and route
        lookup sends both points to FOSSGIS.
      </p>
    </dialog>
  );
}
