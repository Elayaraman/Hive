import { useState } from 'react';
import { countdown, type Session } from '@hive/shared/client';
export function Codes({ session, now }: { session: Session; now: number }) {
  const [join, set] = useState(false);
  const links = session.circle?.links;
  const active = links?.until && Date.parse(links.until) > now;
  return (
    <section className="card connect">
      <h2>Connect with a Hive code</h2>
      {active && (
        <p>
          <b className="code-number">{links.code}</b> · {countdown(links.until!, now)} left · reusable
        </p>
      )}
      <div className="actions">
        <button className="outline" onClick={() => session.change('/codes', 'POST')}>
          {active ? 'New code' : 'Create code'}
        </button>
        <button className="outline" onClick={() => set(!join)}>
          Join with code
        </button>
      </div>
      {join && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const code = new FormData(e.currentTarget).get('code');
            if (await session.change('/codes/join', 'POST', { code })) set(false);
          }}
        >
          <label>
            Hive code
            <input required maxLength={4} pattern="[0-9]{4}" inputMode="numeric" name="code" autoFocus />
          </label>
          <p>
            After approval, the owner sees your profile and other code members see your name and email. GPS
            stays off.
          </p>
          <button className="primary">Request to join</button>
        </form>
      )}
      {links?.requests.map((r) => (
        <div key={r.id} className="send-member">
          <strong>{r.mine ? 'Waiting for ' + r.hive : r.name + ' · ' + r.email}</strong>
          {!r.mine && (
            <p>
              Approve only someone you recognise. This connects them with your Hive’s code members and shares
              your profile.
            </p>
          )}
          <div className="actions">
            {!r.mine && (
              <button className="solid" onClick={() => session.change('/codes/' + r.id + '/accept', 'POST')}>
                Approve
              </button>
            )}
            <button onClick={() => session.change('/codes/' + r.id, 'DELETE')}>
              {r.mine ? 'Cancel request' : 'Decline'}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
