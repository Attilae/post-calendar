import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Film,
  Image as ImageIcon,
  Lightbulb,
  Layers,
  List,
  Music2,
  Plus,
  Radio,
  RefreshCw,
  X,
} from 'lucide-react';
import type { Entry, EntryInput } from '../lib/calendar';
import {
  budapestToday,
  calendarDays,
  formats,
  statuses,
} from '../lib/presentation';

const formatIcon = {
  Reel: Film,
  Photo: ImageIcon,
  Carousel: Layers,
  Story: Radio,
};
const labelDate = (
  date: string,
  options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' },
) =>
  new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  );
type Scheduled = Entry & { date: string };
const isScheduled = (entry: Entry): entry is Scheduled => entry.date !== null;
const empty = (date: string | null): EntryInput => ({
  title: '',
  date,
  time: '19:00',
  format: 'Photo',
  status: 'Idea',
  optional: false,
  notes: '',
  caption: '',
  link: '',
  duration: null,
});
const active = (entry: Entry) => !['Posted', 'Skipped'].includes(entry.status);

export default function Calendar() {
  const [today, setToday] = useState(budapestToday);
  const [month, setMonth] = useState(() => budapestToday().slice(0, 7));
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('All formats');
  const [view, setView] = useState<'month' | 'list'>('month');
  const [editing, setEditing] = useState<Entry | null>(null);
  const [form, setForm] = useState<EntryInput>(empty(today));
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState('');
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [ideaTitle, setIdeaTitle] = useState('');
  const [addingIdea, setAddingIdea] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const helpDialog = useRef<HTMLDialogElement>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/entries', { cache: 'no-store' });
      const data = await response.json();
      if (response.status === 401 && data.signIn) {
        window.location.assign(data.signIn);
        return;
      }
      if (!response.ok)
        throw new Error(data.error || 'Could not load the calendar.');
      setEntries(data.entries);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the calendar.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(() => {
      setToday(budapestToday());
      load();
    }, 30000);
    window.addEventListener('focus', load);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', load);
    };
  }, [load]);
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => setNotice(''), 4500);
      return () => clearTimeout(t);
    }
  }, [notice]);

  function open(entry?: Entry, date: string | null = today) {
    setEditing(entry ?? null);
    setForm(
      entry
        ? {
            title: entry.title,
            date: entry.date,
            time: entry.time,
            format: entry.format,
            status: entry.status,
            optional: entry.optional,
            notes: entry.notes,
            caption: entry.caption,
            link: entry.link,
            duration: entry.duration,
          }
        : empty(date),
    );
    setFormError('');
    setConfirmDelete(false);
    dialog.current?.showModal();
  }
  async function save(remove = false) {
    setSaving(true);
    setFormError('');
    try {
      const payload =
        remove && editing
          ? { id: editing.id, version: editing.version }
          : editing
            ? { id: editing.id, version: editing.version, changes: form }
            : form;
      const response = await fetch('/api/entries', {
        method: remove ? 'DELETE' : editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || 'Could not save your changes.');
      dialog.current?.close();
      if (form.date) setMonth(form.date.slice(0, 7));
      await load();
      setNotice(remove ? 'Entry removed' : 'Saved to your calendar');
    } catch (e) {
      setFormError(
        e instanceof Error ? e.message : 'Could not save your changes.',
      );
    } finally {
      setSaving(false);
    }
  }
  async function addIdea() {
    const title = ideaTitle.trim();
    if (!title) return;
    setAddingIdea(true);
    try {
      const response = await fetch('/api/entries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...empty(null), title }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || 'Could not save this idea.');
      setIdeaTitle('');
      await load();
      setNotice('Idea kept for later');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save this idea.');
    } finally {
      setAddingIdea(false);
    }
  }
  function dragProps(entry: Entry) {
    return {
      draggable: true,
      onDragStart: (e: React.DragEvent) => {
        e.dataTransfer.setData('text/plain', entry.id);
        e.dataTransfer.effectAllowed = 'move';
        setDragging(entry.id);
      },
      onDragEnd: () => {
        setDragging(null);
        setDropTarget(null);
      },
    };
  }
  function dropProps(date: string | null) {
    const key = date ?? 'ideas';
    return {
      onDragOver: (e: React.DragEvent) => {
        if (!dragging) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (dropTarget !== key) setDropTarget(key);
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node))
          setDropTarget((t) => (t === key ? null : t));
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        const id = e.dataTransfer.getData('text/plain') || dragging;
        setDragging(null);
        setDropTarget(null);
        if (id) moveEntry(id, date);
      },
    };
  }
  async function moveEntry(id: string, date: string | null) {
    const entry = entries.find((e) => e.id === id);
    if (!entry || entry.date === date) return;
    const previous = entries;
    setEntries((list) => list.map((e) => (e.id === id ? { ...e, date } : e)));
    try {
      const response = await fetch('/api/entries', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: entry.id,
          version: entry.version,
          changes: { date },
        }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || 'Could not move this plan.');
      setNotice(
        date
          ? `Moved to ${labelDate(date, { weekday: 'short', day: 'numeric', month: 'short' })}`
          : 'Moved to your ideas',
      );
      await load();
    } catch (e) {
      setEntries(previous);
      setError(e instanceof Error ? e.message : 'Could not move this plan.');
      load();
    }
  }
  function moveMonth(step: number) {
    const [y, m] = month.split('-').map(Number);
    setMonth(new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 7));
  }
  function exportCalendar() {
    const blob = new Blob(
      [JSON.stringify({ timezone: 'Europe/Budapest', entries }, null, 2)],
      { type: 'application/json' },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'quiet-signal-calendar.json';
    a.click();
    URL.revokeObjectURL(url);
  }
  const scheduled = entries.filter(isScheduled);
  const ideas = entries.filter((e) => e.date === null);
  const filtered = scheduled.filter(
    (e) => filter === 'All formats' || e.format === filter,
  );
  const monthEntries = filtered.filter((e) => e.date.startsWith(month));
  const upcoming = scheduled
    .filter((e) => active(e) && e.date >= today)
    .slice(0, 4);
  const next = upcoming.find((e) => !e.optional) ?? upcoming[0];
  const pastOpen = scheduled.filter((e) => active(e) && e.date < today).length;
  const plannedCount = monthEntries.filter(
    (e) => active(e) && !e.optional,
  ).length;
  const postedCount = monthEntries.filter((e) => e.status === 'Posted').length;
  const optionalCount = monthEntries.filter(
    (e) => active(e) && e.optional,
  ).length;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="Quiet Signal home">
          <span className="brand-symbol">
            <Radio size={22} strokeWidth={1.4} />
          </span>
          <span>
            quiet signal<small>ARTIST’S CALENDAR</small>
          </span>
        </a>
        <div className="nav-section">
          <span className="eyebrow">YOUR SPACE</span>
          <button
            className="nav-item selected"
            onClick={() => {
              setView('month');
              setMonth(today.slice(0, 7));
            }}
          >
            <CalendarDays size={17} /> Calendar <span className="nav-dot" />
          </button>
          <button
            className="nav-item"
            onClick={() => helpDialog.current?.showModal()}
          >
            <Music2 size={17} /> The approach
          </button>
        </div>
        <div className="sidebar-note">
          <span className="tiny-line" />
          <h3>Room for the music.</h3>
          <p>
            A few things worth sharing.
            <br />
            Plenty of space between them.
          </p>
          <span className="small-label">PHOTOS / VISUALS / LISTENING</span>
        </div>
        <div className="sidebar-bottom">
          <span className="live-dot" /> Private workspace{' '}
          <small>Europe / Budapest</small>
          <button onClick={() => helpDialog.current?.showModal()}>
            Edit with your assistant <ArrowRight size={13} />
          </button>
        </div>
      </aside>
      <main>
        <header className="page-header">
          <div>
            <div className="eyebrow">A LITTLE STRUCTURE. NO PRESSURE.</div>
            <h1>Your next signal.</h1>
            <p>Make room for what you want to share.</p>
          </div>
          <button className="primary" onClick={() => open()}>
            <Plus size={16} /> Add a plan
          </button>
        </header>
        <section className="focus-strip" aria-label="Next planned post">
          <div className="focus-art" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className="focus-copy">
            <span className="eyebrow">
              {next ? 'NEXT ON YOUR CALENDAR' : 'SOME SPACE TO BREATHE'}
            </span>
            <h2>
              {loading
                ? 'Opening your calendar…'
                : (next?.title ?? 'Nothing you need to post.')}
            </h2>
            <p>
              {next
                ? `${labelDate(next.date, { weekday: 'long', day: 'numeric', month: 'short' })} · ${next.time} · ${next.format}${next.duration ? ` · ${next.duration} seconds` : ''}`
                : 'Add an idea whenever something feels worth sharing.'}
            </p>
          </div>
          {next && (
            <button className="quiet-button" onClick={() => open(next)}>
              View plan <ArrowRight size={15} />
            </button>
          )}
        </section>
        {error && (
          <div className="error-banner" role="alert">
            {error}
            <button onClick={load}>Try again</button>
          </div>
        )}
        <div className="workspace-grid">
          <section className="calendar-panel">
            <div className="calendar-toolbar">
              <div className="month-nav">
                <h2>
                  {labelDate(`${month}-01`, { month: 'long', year: 'numeric' })}
                </h2>
                <button
                  className="icon-button"
                  aria-label="Previous month"
                  onClick={() => moveMonth(-1)}
                >
                  <ChevronLeft size={17} />
                </button>
                <button
                  className="icon-button"
                  aria-label="Next month"
                  onClick={() => moveMonth(1)}
                >
                  <ChevronRight size={17} />
                </button>
                <button
                  className="today-button"
                  onClick={() => setMonth(today.slice(0, 7))}
                >
                  Today
                </button>
              </div>
              <div className="view-toggle">
                <button
                  className={view === 'month' ? 'on' : ''}
                  onClick={() => setView('month')}
                  aria-label="Month view"
                  aria-pressed={view === 'month'}
                >
                  <CalendarDays size={15} />
                </button>
                <button
                  className={view === 'list' ? 'on' : ''}
                  onClick={() => setView('list')}
                  aria-label="List view"
                  aria-pressed={view === 'list'}
                >
                  <List size={16} />
                </button>
              </div>
            </div>
            <div className="filter-bar">
              <div className="legend">
                {formats.map((f) => (
                  <span key={f}>
                    <i className={`dot ${f.toLowerCase()}`} />
                    {f}
                  </span>
                ))}
              </div>
              <label>
                <span className="sr-only">Filter by format</span>
                <select
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option>All formats</option>
                  {formats.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </label>
            </div>
            {view === 'month' ? (
              <div className="calendar-scroll">
                <div className="calendar-grid">
                  <div className="weekdays">
                    {['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].map(
                      (day) => (
                        <span key={day}>{day}</span>
                      ),
                    )}
                  </div>
                  <div className="days">
                    {calendarDays(month).map((date) => (
                      <div
                        key={date}
                        className={`day ${date.startsWith(month) ? '' : 'outside'} ${date === today ? 'current' : ''} ${dragging && dropTarget === date ? 'drop-target' : ''}`}
                        onDoubleClick={(e) => {
                          if ((e.target as HTMLElement).closest('button'))
                            return;
                          open(undefined, date);
                        }}
                        {...dropProps(date)}
                      >
                        <button
                          className="day-number"
                          onClick={() => open(undefined, date)}
                          aria-label={`Add plan on ${date}`}
                        >
                          {Number(date.slice(-2))}
                          {date === today && <span>TODAY</span>}
                        </button>
                        <div className="day-entries">
                          {filtered
                            .filter((entry) => entry.date === date)
                            .map((entry) => {
                              const Icon = formatIcon[entry.format];
                              return (
                                <button
                                  key={entry.id}
                                  className={`event ${entry.format.toLowerCase()} ${['Posted', 'Skipped'].includes(entry.status) ? 'finished' : ''} ${dragging === entry.id ? 'dragging' : ''}`}
                                  {...dragProps(entry)}
                                  onClick={() => open(entry)}
                                  aria-label={`${entry.title}, ${entry.format}, ${entry.date}, ${entry.status}`}
                                >
                                  <span className="event-meta">
                                    <Icon size={11} />
                                    {entry.format}
                                    <span>{entry.time}</span>
                                  </span>
                                  <strong>{entry.title}</strong>
                                  {entry.optional ? (
                                    <small>Optional</small>
                                  ) : entry.status === 'Ready' ? (
                                    <small>Ready to share</small>
                                  ) : null}
                                  {entry.status === 'Posted' && (
                                    <small>✓ Posted</small>
                                  )}
                                  {entry.status === 'Skipped' && (
                                    <small>Skipped</small>
                                  )}
                                </button>
                              );
                            })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="list-view">
                {monthEntries.length ? (
                  monthEntries.map((entry) => {
                    const Icon = formatIcon[entry.format];
                    return (
                      <button
                        className="list-entry"
                        key={entry.id}
                        onClick={() => open(entry)}
                      >
                        <span
                          className={`format-icon ${entry.format.toLowerCase()}`}
                        >
                          <Icon size={18} />
                        </span>
                        <span>
                          <strong>{entry.title}</strong>
                          <small>
                            {labelDate(entry.date, {
                              weekday: 'short',
                              day: 'numeric',
                              month: 'short',
                            })}{' '}
                            · {entry.time} · {entry.format}
                            {entry.optional ? ' · Optional' : ''}
                          </small>
                        </span>
                        <span className="status-text">{entry.status}</span>
                        <ChevronRight size={15} />
                      </button>
                    );
                  })
                ) : (
                  <div className="empty-state">
                    <CalendarDays size={28} />
                    <h3>A little open space.</h3>
                    <p>
                      No{' '}
                      {filter === 'All formats'
                        ? 'plans'
                        : filter.toLowerCase() + ' plans'}{' '}
                      this month.
                    </p>
                    <button
                      className="quiet-button"
                      onClick={() => open(undefined, `${month}-01`)}
                    >
                      Add an idea <Plus size={14} />
                    </button>
                  </div>
                )}
              </div>
            )}
            <div className="calendar-footer">
              <span>All times in Budapest · suggestions, not deadlines</span>
              <button
                className="icon-button"
                onClick={load}
                aria-label="Refresh calendar"
              >
                <RefreshCw size={13} />
              </button>
            </div>
          </section>
          <aside className="right-rail">
            <div className="rail-title">
              <h2>Up next</h2>
              <span>{upcoming.length.toString().padStart(2, '0')}</span>
            </div>
            {upcoming.map((entry) => {
              const Icon = formatIcon[entry.format];
              return (
                <button
                  className="upcoming"
                  key={entry.id}
                  onClick={() => open(entry)}
                >
                  <span className="upcoming-date">
                    {labelDate(entry.date, {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short',
                    })}
                    <span>{entry.time}</span>
                  </span>
                  <span className="upcoming-title">{entry.title}</span>
                  <span className="upcoming-meta">
                    <Icon size={12} />
                    {entry.format}
                    <span>·</span>
                    {entry.optional ? 'Optional' : entry.status}
                  </span>
                </button>
              );
            })}
            {!loading && !upcoming.length && (
              <p className="muted">Your next idea can go here.</p>
            )}
            <section
              className={`ideas-panel ${dragging && dropTarget === 'ideas' ? 'drop-target' : ''}`}
              aria-label="Unscheduled ideas"
              {...dropProps(null)}
            >
              <div className="ideas-title">
                <h2>
                  <Lightbulb size={15} /> Ideas
                </h2>
                <span>{ideas.length.toString().padStart(2, '0')}</span>
              </div>
              <p className="ideas-hint">
                No date yet. Drag one onto a day when it feels right.
              </p>
              <form
                className="idea-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  addIdea();
                }}
              >
                <input
                  value={ideaTitle}
                  maxLength={140}
                  onChange={(e) => setIdeaTitle(e.target.value)}
                  placeholder="Something not to forget…"
                  aria-label="New idea"
                  disabled={addingIdea}
                />
                <button
                  type="submit"
                  className="icon-button"
                  aria-label="Keep this idea"
                  disabled={addingIdea || !ideaTitle.trim()}
                >
                  <Plus size={15} />
                </button>
              </form>
              {ideas.map((entry) => {
                const Icon = formatIcon[entry.format];
                return (
                  <button
                    key={entry.id}
                    className={`idea ${entry.format.toLowerCase()} ${dragging === entry.id ? 'dragging' : ''}`}
                    {...dragProps(entry)}
                    onClick={() => open(entry)}
                    aria-label={`${entry.title}, ${entry.format}, unscheduled idea`}
                  >
                    <Icon size={12} />
                    <span>{entry.title}</span>
                  </button>
                );
              })}
              {!loading && !ideas.length && (
                <p className="ideas-empty">
                  Nothing waiting. Drop a plan here to unschedule it.
                </p>
              )}
            </section>
            <div className="rhythm">
              <span className="eyebrow">THIS MONTH</span>
              <div>
                <strong>{plannedCount}</strong>
                <span>planned</span>
                <strong>{optionalCount}</strong>
                <span>optional</span>
                <strong>{postedCount}</strong>
                <span>posted</span>
              </div>
              <p>
                A quiet week is allowed.
                <br />
                One good post can be enough.
              </p>
            </div>
            {pastOpen > 0 && (
              <p className="past-note">
                {pastOpen} earlier {pastOpen === 1 ? 'plan is' : 'plans are'}{' '}
                unmarked. Mark them posted or skipped when you like.
              </p>
            )}
            <button
              className="export-button"
              onClick={exportCalendar}
              disabled={loading}
            >
              <ArrowDownToLine size={14} /> Export your calendar
            </button>
          </aside>
        </div>
        <footer className="page-footer">
          <span>
            quiet signal <span>—</span> a rhythm of your own
          </span>
          <button onClick={() => helpDialog.current?.showModal()}>
            Planning only · no automatic posting <ArrowRight size={12} />
          </button>
        </footer>
      </main>
      <dialog
        ref={dialog}
        className="editor"
        onCancel={(e) => {
          if (saving) e.preventDefault();
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="dialog-heading">
            <div>
              <span className="eyebrow">
                {editing ? 'YOUR PLAN' : 'A NEW IDEA'}
              </span>
              <h2>{editing ? 'Make it yours.' : 'Something worth sharing.'}</h2>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="Close editor"
              disabled={saving}
              onClick={() => dialog.current?.close()}
            >
              <X size={20} />
            </button>
          </div>
          <label>
            What are you sharing?
            <input
              autoFocus
              required
              maxLength={140}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="A photograph, a visual, a track…"
            />
          </label>
          <div className="form-row">
            <label>
              Date
              <input
                type="date"
                required={form.date !== null}
                disabled={form.date === null}
                value={form.date ?? ''}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
              />
            </label>
            <label>
              Time · Budapest
              <input
                type="time"
                required
                value={form.time}
                onChange={(e) => setForm({ ...form, time: e.target.value })}
              />
            </label>
          </div>
          <div className="form-row">
            <label>
              Format
              <select
                value={form.format}
                onChange={(e) =>
                  setForm({
                    ...form,
                    format: e.target.value as EntryInput['format'],
                  })
                }
              >
                {formats.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
            <label>
              Status
              <select
                value={form.status}
                onChange={(e) =>
                  setForm({
                    ...form,
                    status: e.target.value as EntryInput['status'],
                  })
                }
              >
                {statuses.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={form.date === null}
              onChange={(e) =>
                setForm({
                  ...form,
                  date: e.target.checked ? null : (editing?.date ?? today),
                })
              }
            />
            <span>No date yet. Keep it in your ideas.</span>
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={form.optional}
              onChange={(e) => setForm({ ...form, optional: e.target.checked })}
            />
            <span>Optional. Only if you have the time.</span>
          </label>
          <label>
            Notes
            <textarea
              rows={3}
              maxLength={6000}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="The idea, what’s ready, what you need…"
            />
          </label>
          <label>
            Caption draft
            <textarea
              rows={2}
              maxLength={6000}
              value={form.caption}
              onChange={(e) => setForm({ ...form, caption: e.target.value })}
              placeholder="A few words, in your own voice."
            />
          </label>
          <div className="form-row link-row">
            <label>
              Reference or listening link
              <input
                type="url"
                value={form.link}
                onChange={(e) => setForm({ ...form, link: e.target.value })}
                placeholder="https://"
              />
            </label>
            <label>
              Seconds
              <input
                type="number"
                min={1}
                max={86400}
                value={form.duration ?? ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    duration: e.target.value ? Number(e.target.value) : null,
                  })
                }
                placeholder="—"
              />
            </label>
          </div>
          {formError && (
            <div role="alert" className="form-error">
              {formError}
              {formError.includes('Refresh') && (
                <button
                  type="button"
                  onClick={async () => {
                    await load();
                    dialog.current?.close();
                  }}
                >
                  Close and refresh
                </button>
              )}
            </div>
          )}
          <div className="editor-footer">
            {editing ? (
              <button
                type="button"
                className="delete-button"
                disabled={saving}
                onClick={() =>
                  confirmDelete ? save(true) : setConfirmDelete(true)
                }
              >
                {confirmDelete ? 'Confirm removal' : 'Remove plan'}
              </button>
            ) : (
              <span className="muted">Saved privately.</span>
            )}
            <button type="submit" className="primary" disabled={saving}>
              {saving ? (
                'Saving…'
              ) : (
                <>
                  <Check size={15} /> Save plan
                </>
              )}
            </button>
          </div>
        </form>
      </dialog>
      <dialog ref={helpDialog} className="help-dialog">
        <div className="dialog-heading">
          <span className="eyebrow">THE APPROACH</span>
          <button
            className="icon-button"
            aria-label="Close help"
            onClick={() => helpDialog.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        <h2>A rhythm you can keep.</h2>
        <p>
          Share what you notice, what you make visually, and what you listen to.
          Existing music is welcome. Recording a new performance is never a
          requirement.
        </p>
        <div className="help-item">
          <ImageIcon size={18} />
          <div>
            <h3>Photographs</h3>
            <p>
              One strong image and a real observation. Optional when life is
              busy.
            </p>
          </div>
        </div>
        <div className="help-item">
          <Film size={18} />
          <div>
            <h3>Visuals</h3>
            <p>
              Use what you already have. Let the music and the image hold their
              own pace.
            </p>
          </div>
        </div>
        <div className="help-item">
          <Music2 size={18} />
          <div>
            <h3>Recommendations</h3>
            <p>
              A Story, an artist credit, an official link, and a specific reason
              you love it.
            </p>
          </div>
        </div>
        <h3>Edit with your assistant</h3>
        <p>
          Connect this site’s Quiet Signal plugin, then ask: “Move my
          recommendation Story to Saturday” or “Make next week’s photo
          optional.” Browser edits and assistant edits use the same saved
          calendar.
        </p>
        <p className="muted">
          This is a planning calendar. Saving a date does not publish to social
          media, send notifications, or create a reminder. Times are in
          Europe/Budapest; 19:00 is a convenient starting point, not a proven
          best time.
        </p>
      </dialog>
      {notice && (
        <div role="status" className="toast">
          <Check size={15} />
          {notice}
        </div>
      )}
    </div>
  );
}
