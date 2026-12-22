import { writeAudit, writeProvenance } from './audit';
import { nextResourceId } from './synthetic';
import type { ClinicStore, SyntheticAppointment, SyntheticSlot } from './types';

export function releaseExpiredHolds(store: ClinicStore, nowMs = Date.parse(store.nowIso)): string[] {
  const released: string[] = [];
  for (const [holdId, hold] of Object.entries(store.holds)) {
    if (hold.expiresAt <= nowMs) {
      const slot = store.slots.find((item) => item.id === hold.slotId);
      if (slot && slot.status === 'busy-tentative') slot.status = 'free';
      const pending = store.appointments.find(
        (item) => item.slotId === hold.slotId && item.status === 'pending',
      );
      if (pending) pending.status = 'cancelled';
      delete store.holds[holdId];
      released.push(hold.slotId);
    }
  }
  return released;
}

export function findSlots(
  store: ClinicStore,
  visitType: string,
  providerId?: string,
): SyntheticSlot[] {
  releaseExpiredHolds(store);
  const now = Date.parse(store.nowIso);
  return store.slots.filter((slot) => {
    if (slot.status !== 'free') return false;
    if (slot.visitType !== visitType) return false;
    if (providerId && slot.providerId !== providerId) return false;
    const leadMs = slot.leadTimeHours * 60 * 60 * 1000;
    return Date.parse(slot.start) - now >= leadMs;
  });
}

export function holdSlot(
  store: ClinicStore,
  slotId: string,
  patientId: string,
  callId: string,
): { ok: boolean; appointment?: SyntheticAppointment; reason: string } {
  releaseExpiredHolds(store);
  const slot = store.slots.find((item) => item.id === slotId);
  if (!slot) return { ok: false, reason: 'Slot not found.' };
  if (slot.status !== 'free') {
    return { ok: false, reason: 'Slot is not free; hold prevents double-booking.' };
  }
  slot.status = 'busy-tentative';
  const appointment: SyntheticAppointment = {
    id: nextResourceId(store, 'appt'),
    patientId,
    providerId: slot.providerId,
    slotId: slot.id,
    status: 'pending',
    visitType: slot.visitType,
    start: slot.start,
    aiAssisted: true,
  };
  store.appointments.push(appointment);
  const holdId = nextResourceId(store, 'hold');
  store.holds[holdId] = {
    slotId,
    callId,
    expiresAt: Date.parse(store.nowIso) + store.holdTtlMs,
  };
  writeAudit(store, 'C', '0', 'Appointment/$hold', {
    slotId,
    appointmentId: appointment.id,
    status: 'pending',
  });
  writeProvenance(store, `Appointment/${appointment.id}`, 'hold');
  return { ok: true, appointment, reason: 'Slot held; unused holds auto-release.' };
}

export function bookHeldSlot(
  store: ClinicStore,
  appointmentId: string,
  basedOn?: string,
): { ok: boolean; appointment?: SyntheticAppointment; reason: string } {
  const appointment = store.appointments.find((item) => item.id === appointmentId);
  if (!appointment || appointment.status !== 'pending') {
    return { ok: false, reason: 'No pending hold to book.' };
  }
  const slot = store.slots.find((item) => item.id === appointment.slotId);
  if (!slot || slot.status !== 'busy-tentative') {
    return { ok: false, reason: 'Held slot is no longer tentative.' };
  }
  slot.status = 'busy';
  appointment.status = 'booked';
  if (basedOn) appointment.basedOn = basedOn;
  for (const [holdId, hold] of Object.entries(store.holds)) {
    if (hold.slotId === slot.id) delete store.holds[holdId];
  }
  writeAudit(store, 'U', '0', 'Appointment/$book', {
    appointmentId: appointment.id,
    status: 'booked',
    providerId: appointment.providerId,
    basedOn: basedOn ?? null,
  });
  writeProvenance(store, `Appointment/${appointment.id}`, 'book');
  return { ok: true, appointment, reason: 'Appointment booked against live EHR slot.' };
}

export function cancelAppointment(
  store: ClinicStore,
  appointmentId: string,
): SyntheticAppointment | null {
  const appointment = store.appointments.find((item) => item.id === appointmentId);
  if (!appointment) return null;
  appointment.status = 'cancelled';
  const slot = store.slots.find((item) => item.id === appointment.slotId);
  if (slot) slot.status = 'free';
  writeAudit(store, 'U', '0', 'Appointment/cancel', { appointmentId, status: 'cancelled' });
  writeProvenance(store, `Appointment/${appointment.id}`, 'cancel');
  return appointment;
}

export function evaluateLateArrival(
  store: ClinicStore,
  patientId: string,
): { keep: boolean; appointment: SyntheticAppointment | null; reason: string } {
  const appointment = store.appointments.find(
    (item) => item.patientId === patientId && item.status === 'booked',
  );
  if (!appointment) {
    return { keep: false, appointment: null, reason: 'No booked appointment found.' };
  }
  const lateMinutes = (Date.parse(store.nowIso) - Date.parse(appointment.start)) / 60000;
  if (lateMinutes <= 15) {
    return {
      keep: true,
      appointment,
      reason: `Caller is ${Math.round(lateMinutes)} minutes late; live schedule still allows the visit.`,
    };
  }
  return {
    keep: false,
    appointment,
    reason: 'Late arrival exceeds clinic window; offer live reschedule rather than a distant default slot.',
  };
}

export function forceExpireHolds(store: ClinicStore): string[] {
  for (const hold of Object.values(store.holds)) {
    hold.expiresAt = 0;
  }
  return releaseExpiredHolds(store, 1);
}
