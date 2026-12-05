import { useState } from 'react';
import sample from '@hive/shared/sample.json';
import { directions, duration, kilometres } from '@hive/shared/directions';
import { Linking, Keyboard, Pressable, Text, View } from 'react-native';
import type { Coordinate, Place, Route, SharingOptions } from '@hive/shared';
import { dateLabel, type Session } from '@hive/shared/client';
import { client, locationPermission, startGPS, tracker } from './device';
import { Button, Field, Icon, MapView, s } from './ui';

type Props = { session: Session; close: () => void };
export function Planner({ session, close }: Props) {
  const current = session.circle!.sharing;
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState<Coordinate>();
  const [places, setPlaces] = useState<Place[]>();
  const [options, setOptions] = useState<Route[]>([]);
  const [route, setRoute] = useState<Route>();
  const [review, setReview] = useState(false);

  const [picking, setPicking] = useState(false);
  const [pickedPlace, setPickedPlace] = useState<Place>();
  const [pin, setPin] = useState<Coordinate>();
  const [target, setTarget] = useState<Place>();
  const [failure, setFailure] = useState('');
  function google(to: Coordinate | string, mode?: Route['mode']) {
    return (
      <Button
        icon="external-link"
        title="Directions in Google Maps"
        onPress={() => session.run(() => Linking.openURL(directions(to, mode, from)))}
      />
    );
  }
  function find() {
    Keyboard.dismiss();
    void session.run(async () => {
      if (!search.trim()) throw new Error('Enter a destination.');
      setPlaces(undefined);
      if (!picking) setFrom(undefined);
      await locationPermission(false);
      const at = await tracker!.locate();
      setFrom(at);
      const result = await client.request(session.user!, '/planner/places', 'POST', {
        text: search,
        from: at,
      });
      setPlaces(await result.json());
    });
  }
  function choose(to: Place) {
    void session.run(async () => {
      setTarget(to);
      setFailure('');
      try {
        const results: Route[] = await (
          await client.request(session.user!, '/planner/options', 'POST', { to, from })
        ).json();
        if (!results.length) throw new Error('No trackable route found.');
        setOptions(results);
        setRoute(results[0]);
      } catch (e) {
        setFailure(e instanceof Error ? e.message : 'Hive could not load directions.');
      }
    });
  }
  if (picking)
    return (
      <>
        <Text style={s.title}>Pick destination</Text>
        <Field
          label="Search places"
          placeholder="Search a place or address"
          value={search}
          maxLength={150}
          onChangeText={(v) => {
            setSearch(v);
            setPlaces(undefined);
            setPin(undefined);
          }}
          returnKeyType="search"
          onSubmitEditing={find}
        />
        {!!search.trim() && <Button title="Search nearby" icon="search" onPress={find} />}
        {places?.map((p, i) => (
          <Pressable
            key={i}
            style={s.choice}
            onPress={() => {
              setPickedPlace(p);
              setPin(p.at);
              setPlaces(undefined);
              setSearch('');
            }}
          >
            <Text style={s.label}>{p.name}</Text>
          </Pressable>
        ))}
        <Text style={s.small}>
          {places?.length === 0 ? 'No matches. ' : ''}Tap the map to move the pin. Pinch to zoom.
        </Text>
        <MapView
          key="picker"
          height={300}
          center={pickedPlace?.at ?? from}
          onPick={(p) => {
            setPin(p);
            setPlaces(undefined);
            setSearch('');
          }}
        />
        {pin && <Text style={s.label}>{pin === pickedPlace?.at ? pickedPlace.name : 'Dropped pin'}</Text>}
        <Text style={s.small}>Confirming sends the start and destination to FOSSGIS.</Text>
        {pin && from && kilometres(from, pin) > 0.01 && (
          <Button
            primary
            title="Use this destination"
            onPress={() => {
              setPicking(false);
              choose(
                pin === pickedPlace?.at ? pickedPlace : { name: 'Pinned place · ' + pin.join(', '), at: pin },
              );
            }}
          />
        )}
        <Button title="Cancel" onPress={() => setPicking(false)} />
      </>
    );
  if (review) return <Sharing session={session} plan={route} close={close} revise={() => setReview(false)} />;
  const change = (
    <Button
      title="Change destination"
      onPress={() => {
        setTarget(undefined);
        setRoute(undefined);
      }}
    />
  );
  if (target && !route)
    return (
      <>
        <Text style={s.title}>{failure ? 'Directions' : 'Finding routes…'}</Text>
        <Text style={s.text}>{target.name}</Text>
        {!!failure && (
          <>
            <Text style={s.text} accessibilityLiveRegion="polite">
              {failure}
            </Text>
            <Text style={s.small}>
              Opening Google Maps sends both locations to Google. Its directions stay outside Hive.
              {current ? ' Your current trip stays unchanged.' : ''}
            </Text>
            {google(target.at)}
            <Button primary title="Retry Hive routes" icon="refresh-cw" onPress={() => choose(target)} />
            {!current && <Button title="Share without a route" onPress={() => setReview(true)} />}
            {change}
          </>
        )}
      </>
    );
  if (route)
    return (
      <>
        <Text style={s.title}>Choose a route</Text>
        <Text style={s.text}>{route.name}</Text>
        <MapView path={route.path} />
        {options.map((option) => (
          <Pressable
            key={option.mode}
            accessibilityRole="radio"
            accessibilityState={{ checked: option === route }}
            style={[s.row, s.choice, option === route && s.selected]}
            onPress={() => setRoute(option)}
          >
            <Text style={s.action}>{option.mode}</Text>
            <Text style={[s.label, { flex: 1, textAlign: 'right' }]}>
              {duration(option.seconds)} · {(option.metres / 1000).toFixed(1)} km
            </Text>
            <Icon name={route === option ? 'check-circle' : 'circle'} />
          </Pressable>
        ))}
        <Text style={s.small}>
          Hive estimates exclude traffic. Google Maps receives both locations when opened and may suggest a
          different route. Hive tracks the route shown here.
        </Text>
        <Button
          primary
          title={current ? 'Update active route' : 'Choose contacts'}
          icon="arrow-right"
          onPress={async () => {
            if (!current) setReview(true);
            else if (await session.change('/sharing/' + current.id + '/route', 'PUT', route)) close();
          }}
        />
        {google(target!.at, route.mode)}
        {change}
      </>
    );
  return (
    <>
      <Text style={s.title}>Where to?</Text>
      <View style={s.card}>
        <View style={s.row}>
          <Icon name="navigation" />
          <Text style={[s.label, { flex: 1 }]}>From current location</Text>
        </View>
        <View style={s.line} />
        <Field
          label="Destination"
          placeholder="Station, landmark or address"
          value={search}
          onChangeText={(v) => {
            setFrom(undefined);
            setSearch(v);
            setPlaces(undefined);
          }}
          maxLength={150}
          onSubmitEditing={find}
        />
        <Text style={s.small}>
          Online search sends your location and query to Photon. Choosing a result sends both points to
          FOSSGIS for routes. Opening Google Maps shares the search and any current start point with Google.
        </Text>
        <Button primary icon="search" title="Search nearby" onPress={find} />
      </View>
      <Button
        title="Pick destination on map"
        icon="map-pin"
        onPress={() =>
          session.run(async () => {
            Keyboard.dismiss();
            await locationPermission(false);
            setFrom(await tracker!.locate());
            setPickedPlace(undefined);
            setPin(undefined);
            setPlaces(undefined);
            setPicking(true);
          })
        }
      />
      <Text style={s.small}>The picker stays in Hive. OpenStreetMap receives the map area you view.</Text>
      {!!search.trim() && google(search.trim())}
      {!search && client.emulator && (
        <View style={s.card}>
          <Text style={s.name}>Local demo · Cubbon Park</Text>
          <Text style={s.small}>
            Start near MG Road Metro in Bengaluru. This saved walk skips online search. Sharing still sends
            device GPS to selected contacts.
          </Text>
          <Button
            title="Use saved demo walk"
            icon="map"
            onPress={() =>
              session.run(async () => {
                await locationPermission(false);
                const at = await tracker!.locate();
                const walk: Route = { ...sample, path: sample.path as Coordinate[], mode: 'Walk' };
                if (kilometres(at, walk.path[0]) > 0.15)
                  throw new Error('Set the emulator near MG Road Metro (12.97553, 77.60679) and retry.');
                setFrom(at);
                setTarget({ name: walk.name, at: walk.path.at(-1)! });
                setOptions([walk]);
                setRoute(walk);
              })
            }
          />
        </View>
      )}
      {places?.length === 0 && <Text style={s.text}>No matches. Try the street and city.</Text>}
      {places?.map((place, i) => (
        <Pressable key={i} accessibilityRole="button" style={[s.row, s.choice]} onPress={() => choose(place)}>
          <Icon name="map-pin" />
          <View style={{ flex: 1 }}>
            <Text style={s.label}>{place.name}</Text>
            {from && (
              <Text style={s.small}>{kilometres(from, place.at).toFixed(1)} km away · straight line</Text>
            )}
          </View>
          <Icon name="chevron-right" />
        </Pressable>
      ))}
    </>
  );
}

function Choices({
  values,
  value,
  select,
}: {
  values: number[];
  value: number;
  select: (n: number) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', gap: 7, flexWrap: 'wrap' }}>
      {values.map((n) => (
        <Pressable
          key={n}
          accessibilityRole="radio"
          accessibilityState={{ checked: n === value }}
          style={[
            s.choice,
            { padding: 10, minHeight: 45, justifyContent: 'center' },
            n === value && s.selected,
          ]}
          onPress={() => select(n)}
        >
          <Text style={s.label}>{n ? (n >= 60 ? n / 60 + ' hr' : n + ' min') : 'Off'}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Sharing({
  session,
  close,
  plan = null,
  revise,
}: Props & { plan?: Route | null; revise?: () => void }) {
  const hive = session.circle!.hive!;
  const [journeyId, setJourney] = useState<string | null>(null);
  const [ids, setIds] = useState<string[]>([]);
  const [minutes, setMinutes] = useState(plan && plan.seconds > 2700 ? 240 : 60);
  const [interval, setInterval] = useState(15);
  const eligible = hive.invitations.filter((v) => v.member && (!v.journey || v.journey.id === journeyId));
  const selected = eligible.filter((v) => ids.includes(v.id));
  const emergency = hive.invitations.filter((v) => v.member && v.emergency && !v.journey);
  async function share() {
    const started = await session.run(async () => {
      if (!selected.length) throw new Error('Choose at least one contact.');
      await locationPermission(true);
      const input: SharingOptions = {
        journeyId,
        plan,
        minutes,
        interval: interval || null,
        invitationIds: selected.map((v) => v.id),
      };
      const grant = await (await client.request(session.user!, '/sharing', 'POST', input)).json();
      await startGPS(grant);
    });
    if (started) close();
  }
  return (
    <>
      <Text style={s.title}>Share a journey</Text>
      {plan && (
        <Pressable onPress={revise} style={[s.card, s.row]}>
          <Icon name="flag" />
          <Text style={[s.label, { flex: 1 }]}>
            {plan.name} · {plan.mode}
          </Text>
          <Icon name="edit-2" />
        </Pressable>
      )}
      {hive.journeys.length > 0 && (
        <>
          <Text style={s.name}>Access group</Text>
          {[null, ...hive.journeys].map((j) => (
            <Pressable
              key={j?.id || 'all'}
              style={[s.choice, journeyId === (j?.id ?? null) && s.selected]}
              onPress={() => {
                setJourney(j?.id ?? null);
                setIds([]);
              }}
            >
              <Text style={s.label}>
                {j ? j.name + ' · Until ' + dateLabel(j.endsAt) : 'Ongoing contacts'}
              </Text>
            </Pressable>
          ))}
        </>
      )}
      <Text style={s.name}>Who can follow you?</Text>
      {!eligible.length && <Text style={s.text}>Choose a journey group or invite someone in My Hive.</Text>}
      {eligible.map((v) => {
        const checked = ids.includes(v.id);
        return (
          <Pressable
            key={v.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked }}
            style={[s.choice, s.row, checked && s.selected]}
            onPress={() => setIds(checked ? ids.filter((id) => id !== v.id) : [...ids, v.id])}
          >
            <View style={{ flex: 1 }}>
              <Text style={s.name}>{v.member!.name}</Text>
              <Text style={s.small}>{v.email}</Text>
            </View>
            <Icon name={checked ? 'check-square' : 'square'} />
          </Pressable>
        );
      })}
      <Text style={s.name}>Share for up to</Text>
      <Choices
        values={[30, 60, 120, 240]}
        value={minutes}
        select={(n) => {
          setMinutes(n);
          if (interval >= n) setInterval(15);
        }}
      />
      {plan && plan.seconds > minutes * 60 && (
        <Text style={s.text}>
          Sharing ends before your estimated arrival. Start a new session if you need more time.
        </Text>
      )}
      <Text style={s.name}>Check in every</Text>
      <Choices values={[0, 1, 5, 15, 30].filter((n) => n < minutes)} value={interval} select={setInterval} />
      <Text style={s.small}>
        Selected contacts see your route, GPS, battery and check-ins, including while Hive is in the
        background.{journeyId ? ' Journey expiry ends sharing early.' : ''}
      </Text>
      <Text style={s.small}>
        Alerts share your last fix and subsequent movement with these contacts
        {emergency.length
          ? ' and ongoing emergency contacts (' + emergency.map((v) => v.member!.name).join(', ') + ')'
          : ''}
        . Incident reports remain for 24 hours after resolution.
        {plan ? ' Route changes can prompt check-ins even with the timer off.' : ''}
      </Text>
      <Button primary icon="navigation" title="Start sharing" onPress={share} />
    </>
  );
}
