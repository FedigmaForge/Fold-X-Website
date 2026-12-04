import { useEffect, useState } from 'react'
import { Send, FlaskConical, Mail } from 'lucide-react'
import toast from 'react-hot-toast'
import { sendNewsletter, getNewsletterCampaigns } from '@/services/api'

const inputCls = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-violet-400 bg-white'

// Admin → Subscribers: write a newsletter, send yourself a test, then send it
// to everyone. Each email carries a one-click unsubscribe link.
export default function NewsletterComposer({ subscriberCount, canSend }) {
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [campaigns, setCampaigns] = useState([])

  const loadCampaigns = () => getNewsletterCampaigns().then(setCampaigns).catch(() => {})
  useEffect(() => { loadCampaigns() }, [])

  const send = async (test) => {
    if (!subject.trim() || !body.trim()) { toast.error('Write a subject and a message first'); return }
    if (!test && !confirm(`Send “${subject}” to all ${subscriberCount} subscribers? This can’t be undone.`)) return
    setBusy(true)
    try {
      const r = await sendNewsletter({ subject, body, test })
      if (!r.live) toast('Email isn’t connected yet (SMTP_PASS is empty) — nothing was actually delivered.', { icon: '⚠️' })
      if (test) toast.success(`Test sent to ${r.sentTo}`)
      else {
        toast.success(`Sending to ${r.recipients} subscribers`)
        setSubject('')
        setBody('')
        setTimeout(loadCampaigns, 1500)
      }
    } catch (err) {
      toast.error(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 space-y-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-900"><Mail size={16} className="text-gray-400" /> Send a newsletter</h2>
      <fieldset disabled={!canSend || busy} className="space-y-3">
        <input value={subject} maxLength={150} onChange={(e) => setSubject(e.target.value)} placeholder="Subject, e.g. The Winter Edit is here" aria-label="Subject" className={inputCls} />
        <textarea
          rows={8}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={'Write your message. Blank line = new paragraph.\n- Lines starting with a dash become a list\n**bold**  ·  [link text](/new/women)'}
          aria-label="Message"
          className={`${inputCls} resize-y font-mono text-[13px]`}
        />
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => send(true)} className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-gray-200 text-sm text-gray-700 hover:border-violet-400">
            <FlaskConical size={14} /> Send me a test
          </button>
          <button type="button" onClick={() => send(false)} disabled={!subscriberCount} className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-violet-600 text-white text-sm font-medium hover:bg-violet-700 disabled:opacity-40">
            <Send size={14} /> Send to {subscriberCount ?? 0} subscriber{subscriberCount === 1 ? '' : 's'}
          </button>
        </div>
        <p className="text-xs text-gray-400">Sent from the store’s Gmail account (about 500 emails a day). A larger list needs a mail service set up as SMTP.</p>
      </fieldset>

      {campaigns.length > 0 && (
        <div className="border-t border-gray-100 pt-4">
          <p className="text-xs font-medium text-gray-500 mb-2">Sent</p>
          <ul className="divide-y divide-gray-50 text-sm">
            {campaigns.map((c) => (
              <li key={c.id} className="py-2 flex items-center justify-between gap-3">
                <span className="text-gray-800 truncate">{c.subject}</span>
                <span className="text-xs text-gray-400 shrink-0">
                  {c.sentCount} sent · {new Date(c.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}{c.sentBy ? ` · ${c.sentBy}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
