import { useEffect, useState } from 'react'
import { Pencil, Trash2, Star } from 'lucide-react'
import toast from 'react-hot-toast'
import { getSavedAddresses, saveAddresses } from '@/services/api'
import { INDIAN_STATES } from '@/data/indianStates'

const EMPTY = { label: 'Home', name: '', phone: '', line1: '', city: '', state: '', pincode: '' }

// Account → Addresses: add, edit, remove, choose the default (used first at checkout)
export default function SavedAddresses({ defaultName = '' }) {
  const [list, setList] = useState(null)
  const [editing, setEditing] = useState(null) // index, or 'new'
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    getSavedAddresses().then(setList).catch(() => setList([]))
  }, [])

  const persist = async (next, msg) => {
    setBusy(true)
    try {
      setList(await saveAddresses(next))
      setEditing(null)
      toast.success(msg)
    } catch (err) {
      toast.error(err.message)
    } finally {
      setBusy(false)
    }
  }

  const startNew = () => { setForm({ ...EMPTY, name: defaultName }); setEditing('new') }
  const startEdit = (i) => { setForm(list[i]); setEditing(i) }
  const submit = (e) => {
    e.preventDefault()
    const next = editing === 'new' ? [...list, { ...form, isDefault: list.length === 0 }] : list.map((a, i) => (i === editing ? form : a))
    persist(next, 'Address saved')
  }
  const remove = (i) => {
    if (!confirm('Remove this address?')) return
    const next = list.filter((_, x) => x !== i)
    if (list[i].isDefault && next[0]) next[0] = { ...next[0], isDefault: true }
    persist(next, 'Address removed')
  }
  const makeDefault = (i) => persist(list.map((a, x) => ({ ...a, isDefault: x === i })), 'Default address updated')
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  if (list === null) return <div className="panel-brand p-6 max-w-2xl h-32 animate-pulse" />

  return (
    <div className="max-w-2xl space-y-4">
      {list.length === 0 && editing === null && (
        <p className="panel-brand p-6 text-brown-mid font-sans font-light text-center">No saved addresses yet. Save one for faster checkout.</p>
      )}

      <div className="grid sm:grid-cols-2 gap-4">
        {list.map((a, i) => editing === i ? null : (
          <div key={a.id} className={`panel-brand p-5 text-sm font-sans ${a.isDefault ? 'ring-1 ring-brown' : ''}`}>
            <div className="flex items-center justify-between mb-2">
              <p className="text-[10px] tracking-luxury uppercase text-brown">{a.label}{a.isDefault && <span className="ml-2 text-brown-mid normal-case tracking-normal">· Default</span>}</p>
              <div className="flex gap-1">
                <button onClick={() => startEdit(i)} className="p-1 text-brown-mid hover:text-brown" aria-label={`Edit ${a.label} address`}><Pencil size={14} /></button>
                <button onClick={() => remove(i)} disabled={busy} className="p-1 text-brown-mid hover:text-red-600" aria-label={`Remove ${a.label} address`}><Trash2 size={14} /></button>
              </div>
            </div>
            <p className="text-brown">{a.name}</p>
            <p className="font-light text-brown-mid">{a.line1}<br />{a.city}, {a.state} {a.pincode}<br />{a.phone}</p>
            {!a.isDefault && (
              <button onClick={() => makeDefault(i)} disabled={busy} className="mt-3 inline-flex items-center gap-1 text-[11px] text-brown-mid hover:text-brown">
                <Star size={12} /> Use as default
              </button>
            )}
          </div>
        ))}
      </div>

      {editing !== null ? (
        <form onSubmit={submit} className="panel-brand p-6 space-y-4">
          <p className="text-[11px] tracking-luxury font-sans uppercase text-brown">{editing === 'new' ? 'New address' : 'Edit address'}</p>
          <div className="grid sm:grid-cols-2 gap-4">
            <div><label className="label-brand">Label</label><input value={form.label} onChange={(e) => set('label', e.target.value)} placeholder="Home, Office…" className="input-brand" /></div>
            <div><label className="label-brand">Full Name *</label><input required value={form.name} onChange={(e) => set('name', e.target.value)} className="input-brand" /></div>
            <div className="sm:col-span-2"><label className="label-brand">Address *</label><input required value={form.line1} onChange={(e) => set('line1', e.target.value)} placeholder="House / flat, street, area" className="input-brand" /></div>
            <div><label className="label-brand">City *</label><input required value={form.city} onChange={(e) => set('city', e.target.value)} className="input-brand" /></div>
            <div>
              <label className="label-brand">State *</label>
              <select required value={form.state} onChange={(e) => set('state', e.target.value)} className="input-brand">
                <option value="" disabled>Select state</option>
                {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div><label className="label-brand">Pincode *</label><input required inputMode="numeric" value={form.pincode} onChange={(e) => set('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))} className="input-brand" /></div>
            <div><label className="label-brand">Phone *</label><input required type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} className="input-brand" /></div>
          </div>
          <div className="flex gap-3">
            <button type="submit" disabled={busy} className="btn-brand-primary">{busy ? 'Saving…' : 'Save address'}</button>
            <button type="button" onClick={() => setEditing(null)} className="text-[11px] tracking-luxury font-sans uppercase text-brown-mid hover:text-brown px-3">Cancel</button>
          </div>
        </form>
      ) : list.length < 8 && (
        <button onClick={startNew} className="w-full border border-dashed border-border py-3 text-[11px] tracking-luxury font-sans uppercase text-brown-mid hover:border-brown hover:text-brown transition-colors">
          + Add New Address
        </button>
      )}
    </div>
  )
}
