import { useState, useEffect } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faChevronDown, faChevronUp, faCopy, faCheck, faTrash, faPlus, faUsers } from '@fortawesome/free-solid-svg-icons';

const MY_VENMO = window.location.pathname.startsWith('/demo') ? '@demo-user' : (import.meta.env.VITE_MY_VENMO || '');
const MY_ZELLE = window.location.pathname.startsWith('/demo') ? '555-0100' : (import.meta.env.VITE_MY_ZELLE || '');

function money(n) {
  return (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(2);
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export default function PeopleTab({ token }) {
  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(null);
  const [copied, setCopied]   = useState(null);
  const [contacts, setContacts] = useState([]);
  // Add IOU form
  const [showForm, setShowForm] = useState(false);
  const [formPerson, setFormPerson] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formNote, setFormNote]     = useState('');
  const [formDirection, setFormDirection] = useState('owes'); // owes | iowe
  // Record payment (per expanded person)
  const [payAmount, setPayAmount] = useState('');
  const [confirmSettle, setConfirmSettle] = useState(false);

  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  async function load() {
    try {
      const res = await fetch('/api/people', { headers });
      if (res.ok) setData(await res.json());
    } catch (_) {}
    setLoading(false);
  }

  useEffect(() => {
    load();
    fetch('/api/contacts', { headers })
      .then(r => r.ok ? r.json() : [])
      .then(setContacts)
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function addIou() {
    const amt = parseFloat(formAmount);
    if (!formPerson.trim() || !amt) return;
    await fetch('/api/ious', {
      method: 'POST', headers,
      body: JSON.stringify({
        person: formPerson.trim(),
        amount: formDirection === 'owes' ? Math.abs(amt) : -Math.abs(amt),
        note: formNote.trim(),
      }),
    });
    setFormPerson(''); setFormAmount(''); setFormNote(''); setShowForm(false);
    load();
  }

  async function recordPayment(person, amount) {
    const amt = Math.abs(parseFloat(amount));
    if (!amt) return;
    await fetch('/api/ious/payment', {
      method: 'POST', headers,
      body: JSON.stringify({ person: person.name, amount: amt }),
    });
    setPayAmount('');
    load();
  }

  async function deleteIou(id) {
    await fetch(`/api/ious/${id}`, { method: 'DELETE', headers });
    load();
  }

  function reminderText(person) {
    const lines = person.items
      .filter(i => Math.sign(i.amount) === Math.sign(person.net))
      .map(i => `- ${i.label}: ${money(Math.abs(i.amount))}${i.split_id ? ` (${window.location.origin}/split/${i.split_id})` : ''}`);
    const head = person.net > 0
      ? `Hey ${person.name.split(' ')[0]}, quick reminder you owe ${money(person.net)} total:`
      : `Hey ${person.name.split(' ')[0]}, I owe you ${money(-person.net)} total:`;
    const pay = person.net > 0 && (MY_ZELLE || MY_VENMO)
      ? `\n\n${[MY_ZELLE && `Zelle ${MY_ZELLE}`, MY_VENMO && `Venmo ${MY_VENMO}`].filter(Boolean).join('\n')}`
      : '';
    return `${head}\n${lines.join('\n')}${pay}`;
  }

  function reminderSmsHref(person) {
    const contact = contacts.find(c => c.name === person.name);
    let number = (contact?.phone || '').replace(/[^\d+]/g, '');
    if (!number) {
      const zelleDigits = (contact?.zelle || '').replace(/\D/g, '');
      if (zelleDigits.length >= 10) number = zelleDigits;
    }
    return `sms:${number}&body=${encodeURIComponent(reminderText(person))}`;
  }

  async function copyReminder(person) {
    try {
      await navigator.clipboard.writeText(reminderText(person));
      setCopied(person.name);
      setTimeout(() => setCopied(null), 2000);
    } catch (_) {
      prompt('Copy this reminder:', reminderText(person));
    }
  }

  if (loading) return <div className="spinner" />;

  const people = data?.people || [];

  return (
    <>
      <div className="card">
        <div className="card-header">
          <span className="card-title">Who owes me</span>
          <button className="people-add-btn" onClick={() => setShowForm(s => !s)} title="Add IOU">
            <FontAwesomeIcon icon={faPlus} />
          </button>
        </div>
        <div className="people-totals">
          <div>
            <div className="people-total-label">Owed to you</div>
            <div className="people-total-value" style={{ color: 'var(--green)' }}>{money(data?.total_owed_to_me || 0)}</div>
          </div>
          <div>
            <div className="people-total-label">You owe</div>
            <div className="people-total-value" style={{ color: 'var(--red)' }}>{money(data?.total_i_owe || 0)}</div>
          </div>
        </div>

        {showForm && (
          <div className="people-form">
            <div className="people-direction">
              <button className={formDirection === 'owes' ? 'active' : ''} onClick={() => setFormDirection('owes')}>They owe me</button>
              <button className={formDirection === 'iowe' ? 'active' : ''} onClick={() => setFormDirection('iowe')}>I owe them</button>
            </div>
            <input className="text-input" placeholder="Person" value={formPerson}
              onChange={e => setFormPerson(e.target.value)} list="people-contacts" />
            <datalist id="people-contacts">
              {contacts.map(c => <option key={c.name} value={c.name} />)}
              {people.map(p => <option key={p.name} value={p.name} />)}
            </datalist>
            <input className="text-input" placeholder="Amount" inputMode="decimal" value={formAmount}
              onChange={e => setFormAmount(e.target.value)} />
            <input className="text-input" placeholder="What for (optional)" value={formNote}
              onChange={e => setFormNote(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && addIou()} />
            <button className="btn-primary" onClick={addIou}
              disabled={!formPerson.trim() || !parseFloat(formAmount)}>Add</button>
          </div>
        )}

        {people.length === 0 && !showForm && (
          <div className="empty-state">
            <FontAwesomeIcon icon={faUsers} className="empty-icon" />
            <span className="empty-text">All settled up — nobody owes anybody</span>
          </div>
        )}

        {people.map(person => {
          const isOpen = expanded === person.name;
          return (
            <div key={person.name} className="people-row-wrap">
              <button className="people-row" onClick={() => { setExpanded(isOpen ? null : person.name); setPayAmount(''); setConfirmSettle(false); }}>
                <span className="split-person-avatar">{(person.name?.[0] || '?').toUpperCase()}</span>
                <span className="people-row-info">
                  <span className="people-row-name">{person.name}</span>
                  <span className="people-row-meta">
                    {person.net > 0 ? 'owes you' : 'you owe'} · oldest {person.oldest_days === 0 ? 'today' : `${person.oldest_days}d`}
                  </span>
                </span>
                <span className="people-row-amount" style={{ color: person.net > 0 ? 'var(--green)' : 'var(--red)' }}>
                  {money(Math.abs(person.net))}
                </span>
                <FontAwesomeIcon icon={isOpen ? faChevronUp : faChevronDown} className="people-chevron" />
              </button>

              {isOpen && (
                <div className="people-detail">
                  {person.items.map((item, i) => (
                    <div key={i} className="people-item">
                      <span className="people-item-label">
                        {item.split_id
                          ? <a href={`/split/${item.split_id}`}>{item.label}</a>
                          : item.label}
                        <span className="people-item-date"> · {formatDate(item.date)}</span>
                      </span>
                      <span style={{ color: item.amount > 0 ? 'var(--green)' : 'var(--red)' }}>
                        {item.amount > 0 ? '+' : '-'}{money(Math.abs(item.amount))}
                      </span>
                      {item.id && (
                        <button className="people-item-delete" title="Delete entry" onClick={() => deleteIou(item.id)}>
                          <FontAwesomeIcon icon={faTrash} />
                        </button>
                      )}
                    </div>
                  ))}
                  <div className="people-pay-row">
                    <input className="text-input people-pay-input" placeholder="Payment amount" inputMode="decimal"
                      value={payAmount} onChange={e => setPayAmount(e.target.value)} />
                    <button className="people-record-btn" disabled={!parseFloat(payAmount)}
                      onClick={() => recordPayment(person, payAmount)}>Record payment</button>
                  </div>
                  <div className="people-remind-row">
                    <a className="btn-secondary people-reminder-btn" href={reminderSmsHref(person)}>
                      Text reminder
                    </a>
                    <button className="btn-secondary people-copy-btn" title="Copy reminder text" onClick={() => copyReminder(person)}>
                      <FontAwesomeIcon icon={copied === person.name ? faCheck : faCopy} />
                    </button>
                  </div>
                  {confirmSettle ? (
                    <div className="people-settle-confirm">
                      <span>Settle the full {money(Math.abs(person.net))}?</span>
                      <button className="people-settle-yes"
                        onClick={() => { setConfirmSettle(false); recordPayment(person, Math.abs(person.net)); }}>
                        Yes, settled
                      </button>
                      <button className="people-settle-no" onClick={() => setConfirmSettle(false)}>Cancel</button>
                    </div>
                  ) : (
                    <button className="people-settle-btn" onClick={() => setConfirmSettle(true)}>
                      <FontAwesomeIcon icon={faCheck} /> Mark settled
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
