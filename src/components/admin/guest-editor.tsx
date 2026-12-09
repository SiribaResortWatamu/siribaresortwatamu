"use client";

import { useActionState } from "react";
import { saveGuest } from "@/app/actions/admin/operations";
import { IDLE } from "@/lib/action-state";
import {
  AdminField,
  FormFeedback,
  FormSection,
  SubmitButton,
} from "@/components/admin/form";
import type { Guest } from "@/lib/types";

export function GuestEditor({ guest }: { guest: Guest }) {
  const [state, formAction] = useActionState(saveGuest, IDLE);
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="id" value={guest.id} />
      <FormFeedback state={state} />

      <FormSection
        title="Guest details"
        description="Changes also update this guest's bookings. Invoices and receipts already issued are not changed."
      >
        <AdminField label="Name" error={errors.name}>
          <input name="name" className="input" defaultValue={guest.name} required />
        </AdminField>

        <AdminField label="Email" hint="optional" error={errors.email}>
          <input
            name="email"
            type="email"
            className="input"
            defaultValue={guest.email ?? ""}
          />
        </AdminField>

        <div className="grid gap-4 sm:grid-cols-2">
          <AdminField label="Phone">
            <input
              name="phone"
              type="tel"
              className="input"
              defaultValue={guest.phone ?? ""}
            />
          </AdminField>
          <AdminField label="WhatsApp">
            <input
              name="whatsapp"
              type="tel"
              className="input"
              defaultValue={guest.whatsapp ?? ""}
            />
          </AdminField>
        </div>

        <AdminField label="Country">
          <input name="country" className="input" defaultValue={guest.country ?? ""} />
        </AdminField>

        <AdminField label="Notes" hint="preferences, allergies, anything worth remembering">
          <textarea
            name="notes"
            rows={6}
            className="textarea"
            defaultValue={guest.notes ?? ""}
          />
        </AdminField>

        <SubmitButton className="w-full">Save guest</SubmitButton>
      </FormSection>
    </form>
  );
}
