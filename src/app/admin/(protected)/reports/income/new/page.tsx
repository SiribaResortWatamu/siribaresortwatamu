import { PageHeader } from "@/components/admin/ui";
import { OtherIncomeForm } from "@/components/admin/payment-forms";
import { getSettings } from "@/lib/data/settings";

export const metadata = { title: "Record income" };

export default async function NewIncomePage() {
  const settings = await getSettings();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Record other income"
        subtitle="Money received that is not against a booking."
        back={{ href: "/admin/reports", label: "Reports" }}
      />
      <div className="max-w-2xl">
        <OtherIncomeForm defaultCurrency={settings?.default_currency ?? "KES"} />
      </div>
    </div>
  );
}
