// Help, support tickets, Learn and Legal. All sample content until the team
// writes the real articles and lessons.

import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, formatDateTime } from '../api.js'
import { useLoad } from '../session.jsx'
import { Card, Empty, ErrorNote, Field, KV, Loading, PageHead, Pill, RegulatedText, Row, SampleChip, SampleNote, Tabs } from '../components/ui.jsx'
import { useDebounced } from '../components/ui.jsx'

export function Help() {
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const help = useLoad(() => api.extras.help(dq), [dq])
  const [open, setOpen] = useState(null)
  const d = help.data

  return (
    <div className="stack">
      <PageHead title={<>Help <SampleChip /></>} sub="Answers in plain words. If you cannot find yours, write to us.">
        <Link className="btn btn-primary" to="/help/tickets">Write to us</Link>
      </PageHead>
      <input type="search" placeholder="Search help" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search help" />
      {help.loading && !d ? <Loading rows={4} /> : (
        <div className="split">
          <Card title={q ? 'Answers' : 'Popular questions'}>
            {(d?.articles || []).length === 0 && <Empty title="Nothing matches">Try fewer words, or write to us.</Empty>}
            {(d?.articles || []).map((a) => (
              <div key={a.id} className="list-row" style={{ display: 'block' }}>
                <button className="linkbtn" onClick={() => setOpen(open === a.id ? null : a.id)} aria-expanded={open === a.id}>{a.title}</button>
                {open === a.id && <p className="small" style={{ marginTop: 8 }}>{a.body}</p>}
              </div>
            ))}
          </Card>
          <div className="stack">
            <Card title="Topics">{(d?.topics || []).map((t) => <Row key={t.title} title={t.title} sub={t.note} />)}</Card>
            <Card title="Contact">
              <KV k="Email" v={d?.contact.email} />
              <p className="xs muted">{d?.contact.reply}</p>
            </Card>
          </div>
        </div>
      )}
    </div>
  )
}

export function Tickets() {
  const list = useLoad(() => api.extras.tickets())
  const [sel, setSel] = useState(null)
  const [form, setForm] = useState({ subject: '', message: '' })
  const [reply, setReply] = useState('')
  const [err, setErr] = useState(null)
  const tickets = list.data || []
  const open = tickets.find((t) => t.id === sel) || null

  async function create() {
    setErr(null)
    try { const r = await api.extras.newTicket(form); setForm({ subject: '', message: '' }); setSel(r.data.id); list.reload() } catch (e) { setErr(e) }
  }
  async function send() {
    setErr(null)
    try { await api.extras.replyTicket(open.id, reply); setReply(''); list.reload() } catch (e) { setErr(e) }
  }

  return (
    <div className="stack">
      <PageHead title="Your requests" sub="Everything you have sent us, and what we said." back={{ to: '/help', label: 'Help' }} />
      <div className="split">
        <Card title="Requests">
          {list.loading ? <Loading rows={3} /> : tickets.length === 0 ? <Empty title="No requests yet">Write to us from the form.</Empty> : tickets.map((t) => (
            <button key={t.id} className="list-row" style={{ width: '100%', textAlign: 'left', background: sel === t.id ? 'var(--panel)' : 'none', border: 0 }} onClick={() => setSel(t.id)}>
              <div className="grow"><div style={{ fontWeight: 600, color: 'var(--ink)' }}>{t.subject}</div><div className="xs muted">{t.id} · {formatDateTime(t.updated_at)}</div></div>
              <Pill kind={t.status === 'open' ? 'warn' : 'good'}>{t.status === 'open' ? 'Open' : 'Answered'}</Pill>
            </button>
          ))}
        </Card>
        <div className="stack">
          {open ? (
            <Card title={open.subject}>
              {open.messages.map((m, i) => (
                <div key={i} className="list-row" style={{ display: 'block' }}>
                  <div className="xs muted">{m.from === 'you' ? 'You' : 'Dividendii'} · {formatDateTime(m.at)}</div>
                  <div className="small">{m.text}</div>
                </div>
              ))}
              <Field label="Reply"><textarea rows="3" value={reply} onChange={(e) => setReply(e.target.value)} /></Field>
              <button className="btn btn-primary" disabled={!reply.trim()} onClick={send}>Send reply</button>
            </Card>
          ) : (
            <Card title="New request">
              <Field label="Subject"><input type="text" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></Field>
              <Field label="What do you need?"><textarea rows="5" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></Field>
              <button className="btn btn-primary" disabled={!form.subject.trim() || !form.message.trim()} onClick={create}>Send</button>
            </Card>
          )}
          <ErrorNote error={err} />
          <p className="xs muted">Your requests are saved here.</p>
        </div>
      </div>
    </div>
  )
}

export function Learn() {
  const learn = useLoad(() => api.extras.learn())
  const [track, setTrack] = useState('All')
  const d = learn.data
  const tracks = ['All', ...new Set((d?.lessons || []).map((l) => l.track))]
  const lessons = (d?.lessons || []).filter((l) => track === 'All' || l.track === track)
  const done = (d?.lessons || []).filter((l) => l.done).length

  return (
    <div className="stack">
      <PageHead title={<>Learn <SampleChip /></>} sub="Short lessons, in plain words." />
      {learn.loading ? <Loading rows={4} /> : (
        <div className="split">
          <div className="stack">
            <Tabs value={track} onChange={setTrack} label="Track" options={tracks.map((t) => ({ value: t, label: t }))} />
            <Card title="Lessons">
              {lessons.map((l) => <Row key={l.id} icon={l.done ? 'check' : 'book'} tone={l.done ? 'up' : ''} title={l.title} sub={`${l.track} · ${l.minutes} min`} right={l.done ? <Pill kind="good">Done</Pill> : null} />)}
              <SampleNote>Lesson text is still to be written.</SampleNote>
            </Card>
          </div>
          <div className="stack">
            <Card title="Your progress">
              <div className="progress"><span style={{ width: `${(done / Math.max(1, d.lessons.length)) * 100}%` }} /></div>
              <p className="small muted mt-sm">{done} of {d.lessons.length} lessons done</p>
            </Card>
            <Card title="Words you will see">{d.glossary.map((g) => <KV key={g.term} k={g.term} v={<span className="small" style={{ fontWeight: 400 }}>{g.meaning}</span>} />)}</Card>
          </div>
        </div>
      )}
    </div>
  )
}

export function Legal() {
  const docs = useLoad(() => api.account.documents())
  const agreed = useLoad(() => api.account.agreements())
  const list = docs.data || []
  const mine = agreed.data || []
  return (
    <div className="stack">
      <PageHead title="Legal" sub="The documents behind your account." />
      <div className="split">
        <Card title="Documents from Bluum Finance">
          {docs.loading ? <Loading rows={4} /> : docs.error ? <ErrorNote error={docs.error} /> : list.map((d) => (
            <Row key={d.id} to={`/legal/${encodeURIComponent(d.id)}`} icon="doc" title={d.title} sub={d.version ? `Version ${d.version}` : ''} />
          ))}
          {docs.meta?.source === 'sample' && <SampleNote>These are placeholders, not Bluum's wording.</SampleNote>}
        </Card>
        <div className="stack">
          <Card title="What you agreed to">
            {agreed.loading ? <Loading rows={2} /> : mine.length === 0 ? <p className="small muted">No record yet.</p> : mine.map((a, i) => (
              <Row key={i} to={`/legal/${encodeURIComponent(a.disclosure_id)}`} icon="check" title={a.title} sub={`${a.version ? `Version ${a.version} · ` : ''}${formatDateTime(a.signed_at)}`} />
            ))}
          </Card>
          <Card title="Also">
            <Row to="/account/fees" icon="doc" title="Fees" sub="What we charge" />
            <Row to="/help/tickets" icon="doc" title="Make a complaint" sub="Send us a request" />
            <KV k="Trading and custody" v="Bluum Finance" />
          </Card>
        </div>
      </div>
    </div>
  )
}

export function LegalDocument() {
  const { id } = useParams()
  const doc = useLoad(() => api.account.document(id), [id])
  const d = doc.data
  const sample = doc.meta?.source === 'sample'
  const back = { to: '/legal', label: 'Legal' }
  if (doc.loading) return <Loading rows={5} />
  if (doc.error || !d) return <div className="stack"><PageHead title="Document not found" back={back} /><ErrorNote error={doc.error} /></div>
  return (
    <div className="stack">
      <PageHead title={d.title || d.id} sub={`From Bluum Finance${d.version ? ` · version ${d.version}` : ''}`} back={back} />
      <Card>
        {d.text && <RegulatedText text={d.text} links={d.links} full />}
        {d.url && !sample && <p className="mt-sm"><a className="btn btn-outline" href={d.url} target="_blank" rel="noreferrer">{d.kind === 'pdf_link' ? 'Open the document (PDF)' : 'Open the full text'}</a></p>}
        {sample && <SampleNote>This is a placeholder, not Bluum's wording. The real document replaces it when the app can reach Bluum.</SampleNote>}
      </Card>
    </div>
  )
}
