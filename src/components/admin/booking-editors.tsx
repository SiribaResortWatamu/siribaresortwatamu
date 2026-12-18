"use client";

import { useActionState, useState } from "react";
import { recordPayment, updateBooking } from "@/app/actions/admin/bookings";
import { IDLE } from "@/lib/action-state";
import { Select } from "@/components/ui/select";
import {
  AdminField,
  FormFeedback,
  FormSection,
  SubmitButton,
} from "@/components/admin/form";
import { formatMoney, toDateKey } from "@/lib/format";
import type { Booking, PaymentKind } from "@/lib/types";

export interface ApartmentChoice {
  id: string;
  name: string;
  currency: string;
}

export function BookingEditor({
  booking,
  apartments = [],
}: {
  booking: Booking;
  apartments?: ApartmentChoice[];
}) {
  const [state, formAction] = useActionState(updateBooking, IDLE);
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="id" value={booking.id} />
      <FormFeedback state={state} />

      <FormSection
        title="Edit booking"
        description="Moving the dates or the accommodation re-prices the stay unless you set a different total."
      >
        {apartments.length > 0 && (
          <AdminField
            label="Accommodation"
            error={errors.apartmentId}
            hint="changing it keeps the guest, payments and documents, and re-prices the stay"
          >
            <Select
              name="apartmentId"
              className="select"
              defaultValue={booking.apartment_id ?? ""}
            >
              {apartments.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currency})
                </option>
              ))}
            </Select>
          </AdminField>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <AdminField label="Check-in" error={errors.checkIn}>
            <input
              name="checkIn"
              type="date"
              className="input"
              defaultValue={booking.check_in}
            />
          </AdminField>
          <AdminField label="Check-out" error={errors.checkOut}>
            <input
              name="checkOut"
              type="date"
              className="input"
              defaultValue={booking.check_out}
            />
          </AdminField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <AdminField label="Guests">
            <input
              name="guests"
              type="number"
              min={1}
              className="input"
              defaultValue={booking.guests_count}
            />
          </AdminField>
          <AdminField label="Guest phone">
            <input
              name="phone"
              type="tel"
              className="input"
              defaultValue={booking.guest_phone_snapshot ?? ""}
            />
          </AdminField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <AdminField
            label={`Total (${booking.currency})`}
            hint="change it only for a negotiated price"
          >
            <input
              name="total"
              type="number"
              min={0}
              step="0.01"
              className="input"
              defaultValue={booking.total_snapshot}
            />
          </AdminField>
          <AdminField label={`Deposit required (${booking.currency})`}>
            <input
              name="deposit"
              type="number"
              min={0}
              step="0.01"
              className="input"
              defaultValue={booking.deposit_required}
            />
          </AdminField>
        </div>

        <AdminField label="Special requests">
          <textarea
            name="specialRequests"
            rows={3}
            className="textarea"
            defaultValue={booking.special_requests ?? ""}
          />
        </AdminField>

        <AdminField label="Internal notes" hint="not shown to the guest">
          <textarea
            name="notes"
            rows={4}
            className="textarea"
            defaultValue={booking.notes ?? ""}
          />
        </AdminField>

        <SubmitButton className="w-full">Save changes</SubmitButton>
      </FormSection>
    </form>
  );
}

export function PaymentForm({ booking }: { booking: Booking }) {
  const [state, formAction] = useActionState(recordPayment, IDLE);
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};

  const outstanding = booking.balance;
  const depositDue = Math.max(
    0,
    Math.min(booking.deposit_required - booking.amount_paid, outstanding),
  );
  const [kind, setKind] = useState<PaymentKind>(
    booking.amount_paid > 0 ? "balance" : depositDue > 0 ? "deposit" : "full",
  );
  const [amount, setAmount] = useState("");

  function choose(next: PaymentKind) {
    setKind(next);
    const suggested =
      next === "full" || next === "balance"
        ? outstanding
        : depositDue > 0
          ? depositDue
          : 0;
    setAmount(suggested > 0 ? String(suggested) : "");
  }

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="id" value={booking.id} />
      <FormFeedback state={state} />

      <FormSection
        title="Record a payment"
        description={
          outstanding > 0
            ? `${formatMoney(outstanding, booking.currency)} outstanding.`
            : "This booking is settled in full."
        }
      >
        <input type="hidden" name="kind" value={kind} />
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-sand-deep/60 p-1 text-sm">
          {(
            [
              ["deposit", "Deposit"],
              ["balance", "Balance"],
              ["full", "Full payment"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => choose(value)}
              aria-pressed={kind === value}
              className={`rounded-md px-3 py-2 font-medium transition-colors ${
                kind === value ? "bg-white shadow-sm" : "text-ink-muted hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <AdminField label={`Amount received (${booking.currency})`} error={errors.amount}>
            <input
              name="amount"
              type="number"
              min={0}
              step="0.01"
              className="input"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={outstanding > 0 ? String(outstanding) : "0"}
              required
            />
          </AdminField>
          <AdminField label="Date received">
            <input
              name="date"
              type="date"
              className="input"
              defaultValue={toDateKey(new Date())}
            />
          </AdminField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <AdminField label="Method">
            <input
              name="method"
              className="input"
              list="payment-methods"
              defaultValue={booking.payment_method ?? ""}
              placeholder="M-Pesa"
            />
            <datalist id="payment-methods">
              <option value="M-Pesa" />
              <option value="M-Pesa Paybill" />
              <option value="Bank transfer" />
              <option value="Cash" />
              <option value="Card" />
              <option value="Airbnb payout" />
              <option value="Booking.com payout" />
            </datalist>
          </AdminField>
          <AdminField label="Reference">
            <input
              name="reference"
              className="input"
              defaultValue={booking.payment_reference ?? ""}
              placeholder="Transaction code"
            />
          </AdminField>
        </div>

        <AdminField label="Payment notes">
          <textarea
            name="notes"
            rows={2}
            className="textarea"
            defaultValue={booking.payment_notes ?? ""}
          />
        </AdminField>

        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-sand-deep/60 px-4 py-3 text-sm">
          <input
            type="checkbox"
            name="sendReceipt"
            defaultChecked
            className="mt-0.5 h-4 w-4 shrink-0 accent-[#2c6e6b]"
          />
          <span>
            Email a receipt to the guest
            <span className="block text-xs text-ink-muted">
              Confirms the amount received and the balance remaining.
            </span>
          </span>
        </label>

        <div className="grid gap-2 sm:grid-cols-2">
          <SubmitButton className="w-full">Record payment</SubmitButton>
          <SubmitButton
            className="w-full"
            variant="outline"
            name="issueReceipt"
            value="1"
          >
            Record and issue receipt
          </SubmitButton>
        </div>
      </FormSection>
    </form>
  );
}
