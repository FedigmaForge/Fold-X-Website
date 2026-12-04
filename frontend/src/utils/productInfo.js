import { formatCurrency } from '@/utils/formatCurrency'

// Fills the {placeholders} in a product-info panel (admin → Storefront →
// Product page info) from the store settings. Lines whose placeholder has no
// value yet (e.g. no support phone saved) are dropped rather than shown blank.
export function fillProductInfo(text, settings, countryOfOrigin) {
  const values = {
    store_name: settings.storeName,
    address: String(settings.address ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join(', '),
    support_email: settings.supportEmail,
    support_phone: settings.supportPhone,
    free_shipping_over: settings.freeShippingThreshold != null ? formatCurrency(settings.freeShippingThreshold) : '',
    shipping_fee: settings.flatShippingFee != null ? formatCurrency(settings.flatShippingFee) : '',
    return_days: settings.returnWindowDays != null ? String(settings.returnWindowDays) : '',
    country_of_origin: countryOfOrigin,
  }
  return String(text ?? '')
    .split(/\r?\n/)
    .filter((line) => {
      const keys = [...line.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => k in values)
      return keys.every((k) => String(values[k] ?? '').trim())
    })
    .map((line) => line.replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]).trim() : m)))
    .join('\n')
}
