"use client";

import { Select } from "@/components/ui/select";
import { useActionState, useEffect, useRef } from "react";
import { recordChannelPayment, recordOtherIncome } from "@/app/actions/admin/payments";
import { IDLE } from "@/lib/action-state";
import {
  AdminField,
  FormFeedback,
  FormSection,
  SubmitButton,
} from "@/components/admin/form";
import { OTHER_INCOME_CATEGORIES, PAYMENT_METHODS } from "@/lib/channel-stays";
import { toDateKey } from "@/lib/format";

/** Clear the form once a payment has been saved, ready for the next one. */
function useResetOnSuccess(status: string) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (status === "success") ref.current?.reset();
  }, [status]);
  return ref;
}

const CURRENCIES = ["KES", "USD", "EUR", "GBP"];

function CurrencyField({ defaultValue, error }: { defaultValue: string; error?: string }) {
  const options = CURRENCIES.includes(defaultValue) ? CURRENCIES : [...CURRENCIES, defaultValue];
  return (
    <AdminField label="Currency" error={error}>
      <Select name="currency" className="select" defaultValue={defaultValue}>
        {options.map((code) => (
          <option key={code}>{code}</option>
        ))}
      </Select>
    </AdminField>
  );
}

function MethodField({ defaultValue }: { defaultValue?: string }) {
  return (
    <AdminField label="Method">
      <input
        name="method"
        className="input"
        list="ledger-methods"
        defaultValue={defaultValue}
        placeholder="M-Pesa"
      />
      <datalist id="ledger-methods">
        {PAYMENT_METHODS.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
    </AdminField>
  );
}

export function ChannelPaymentForm({
  blockId,
  sourceLabel,
  defaultCurrency,
  defaultGuest,
}: {
  blockId: string;
  sourceLabel: string;
  defaultCurrency: string;
  defaultGuest?: string;
}) {
  const [state, formAction] = useActionState(recordChannelPayment, IDLE);
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const formRef = useResetOnSuccess(state.status);

  return (
    <form ref={formRef} action={formAction} className="space-y-4">
      <input type="hidden" name="blockId" value={blockId} />
      <FormFeedback state={state} />

      <FormSection
        title="Add a payment"
        description={`Money received from ${sourceLabel} for this stay. Income in reports counts the net amount you received.`}
      >
        <AdminField
          label="Guest name"
          required
          hint={`the channel's calendar does not share it`}
          error={errors.guestName}
        >
          <input name="guestName" className="input" required defaultValue={defaultGuest} />
        </AdminField>

        <div className="grid gap-4 sm:grid-cols-2">
          <AdminField label="Net amount received" required error={errors.amount}>
            <input
              name="amount"
              type="number"
              min={0}
              step="0.01"
              className="input"
              required
            />
          </AdminField>
          <CurrencyField defaultValue={defaultCurrency} error={errors.currency} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <AdminField label="Guest total" hint="optional" error={errors.grossAmount}>
            <input name="grossAmount" type="number" min={0} step="0.01" className="input" />
          </AdminField>
          <AdminField label={`${sourceLabel} fee`} hint="optional" error={errors.feeAmount}>
            <input name="feeAmount" type="number" min={0} step="0.01" className="input" />
          </AdminField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <AdminField label="Payout date" error={errors.paidOn}>
            <input
              name="paidOn"
              type="date"
              className="input"
              defaultValue={toDateKey(new Date())}
              required
            />
          </AdminField>
          <AdminField label="Reference" hint="confirmation code">
            <input name="reference" className="input" placeholder="HMXXXXXXXX" />
          </AdminField>
        </div>

        <MethodField defaultValue={`${sourceLabel} payout`} />

        <AdminField label="Notes">
          <textarea name="notes" rows={2} className="textarea" />
        </AdminField>

        <SubmitButton className="w-full">Record payment</SubmitButton>
      </FormSection>
    </form>
  );
}

export function OtherIncomeForm({ defaultCurrency }: { defaultCurrency: string }) {
  const [state, formAction] = useActionState(recordOtherIncome, IDLE);
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const formRef = useResetOnSuccess(state.status);

  return (
    <form ref={formRef} action={formAction} className="space-y-4">
      <FormFeedback state={state} />

      <FormSection
        title="Income details"
        description="For money that is not against a booking, such as walk-in cash, safaris, transfers or extras."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <AdminField label="Category" required error={errors.category}>
            <Select name="category" className="select" defaultValue={OTHER_INCOME_CATEGORIES[0]}>
              {OTHER_INCOME_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </AdminField>
          <AdminField label="Who paid / for what" required error={errors.label}>
            <input name="label" className="input" required placeholder="e.g. John, Diani day trip" />
          </AdminField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <AdminField label="Amount received" required error={errors.amount}>
            <input
              name="amount"
              type="number"
              min={0}
              step="0.01"
              className="input"
              required
            />
          </AdminField>
          <CurrencyField defaultValue={defaultCurrency} error={errors.currency} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <AdminField label="Date received" error={errors.paidOn}>
            <input
              name="paidOn"
              type="date"
              className="input"
              defaultValue={toDateKey(new Date())}
              required
            />
          </AdminField>
          <MethodField />
        </div>

        <AdminField label="Reference" hint="transaction code">
          <input name="reference" className="input" />
        </AdminField>

        <AdminField label="Notes">
          <textarea name="notes" rows={2} className="textarea" />
        </AdminField>

        <SubmitButton className="w-full">Record income</SubmitButton>
      </FormSection>
    </form>
  );
}
