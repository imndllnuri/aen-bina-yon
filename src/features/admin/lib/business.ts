// The business of a store (migration 0017): saved row <-> form text. Pure functions, so they are easy to test.
import type { Business, BusinessFields } from '../api'
import { blankToNull } from './residents'
import { emptyBusinessForm, type BusinessFormValues, type BusinessValues } from './schemas'

/** Saved row -> form text. */
export function toBusinessForm(b: Business | undefined): BusinessFormValues {
  if (!b) return emptyBusinessForm
  return {
    businessName: b.business_name,
    legalName: b.legal_name ?? '',
    category: b.category ?? '',
    legalForm: b.legal_form ?? '',
    operatedBy: b.operated_by === 'owner' ? 'owner' : 'tenant',
    taxOffice: b.tax_office ?? '',
    taxNumber: b.tax_number ?? '',
    mersisNo: b.mersis_no ?? '',
    tradeRegistryNo: b.trade_registry_no ?? '',
    licenseNo: b.license_no ?? '',
    licenseDate: b.license_date ?? '',
    phone: b.phone ?? '',
    email: b.email ?? '',
    website: b.website ?? '',
    contactName: b.contact_name ?? '',
    contactPhone: b.contact_phone ?? '',
    openingHours: b.opening_hours ?? '',
    startedOn: b.started_on ?? '',
    notes: b.notes ?? '',
  }
}

/** Form values -> what the database stores (empty text is "no value"). */
export function toBusinessFields(v: BusinessValues): BusinessFields {
  return {
    business_name: v.businessName.trim(),
    legal_name: blankToNull(v.legalName),
    category: blankToNull(v.category),
    legal_form: blankToNull(v.legalForm),
    operated_by: v.operatedBy,
    tax_office: blankToNull(v.taxOffice),
    tax_number: blankToNull(v.taxNumber),
    mersis_no: blankToNull(v.mersisNo),
    trade_registry_no: blankToNull(v.tradeRegistryNo),
    license_no: blankToNull(v.licenseNo),
    license_date: blankToNull(v.licenseDate),
    phone: blankToNull(v.phone),
    email: blankToNull(v.email),
    website: blankToNull(v.website),
    contact_name: blankToNull(v.contactName),
    contact_phone: blankToNull(v.contactPhone),
    opening_hours: blankToNull(v.openingHours),
    started_on: blankToNull(v.startedOn),
    notes: blankToNull(v.notes),
  }
}
