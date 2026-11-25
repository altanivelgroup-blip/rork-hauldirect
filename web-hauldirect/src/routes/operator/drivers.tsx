import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";

import { Badge, GoldButton } from "@/components/hd/brand";
import { Field, TextInput } from "@/components/hd/fields";
import { OperatorBar, OperatorGate } from "@/components/hd/operator-chrome";
import { operatorFetch } from "@/components/hd/operator-shell";
import { getPublicConfig } from "@/lib/config.functions";
import type { DriverProfile } from "@/lib/haul";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/operator/drivers")({
  loader: () => getPublicConfig(),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "Drivers · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: DriversPage,
});

function DriversPage() {
  const config = Route.useLoaderData();
  return (
    <OperatorGate firebase={config.firebase}>
      {(session) => <DriversDesk user={session.user} email={session.email} auth={session.auth} />}
    </OperatorGate>
  );
}

function DriversDesk({ user, email, auth }: { user: User; email: string; auth: import("firebase/auth").Auth }) {
  const query = useQuery({
    queryKey: ["operator-drivers"],
    queryFn: () => operatorFetch<{ drivers: DriverProfile[] }>(user, "/api/operator/drivers"),
  });
  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6 lg:px-8">
      <OperatorBar email={email} active="drivers" onSignOut={() => void import("firebase/auth").then(({ signOut }) => signOut(auth))} />
      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div>
          <p className="text-[12px] font-semibold tracking-[0.28em] text-[#E8C979]">CREW</p>
          <h1 className="mt-2 text-[32px] font-bold tracking-tight">Drivers</h1>
          <p className="mt-2 max-w-[52ch] text-[14px] text-[#F4F1EA]/55">
            A driver signs in at their own address and only sees loads you offer or assign. They never see the customer inbox.
          </p>
          {query.isPending ? (
            <Loader2 className="mt-8 size-6 animate-spin text-[#C9A24B]" />
          ) : (
            <ul className="mt-6 flex flex-col gap-3">
              {(query.data?.drivers ?? []).length === 0 && (
                <li className="rounded-[16px] border border-dashed border-[#C9A24B]/30 p-5 text-[14px] text-[#F4F1EA]/55">
                  No drivers yet. Add one, then share the driver sign-in address.
                </li>
              )}
              {query.data?.drivers.map((driver) => (
                <li key={driver.id} className="flex items-center justify-between gap-3 rounded-[16px] border border-[#C9A24B]/25 bg-[#141A24] p-4">
                  <div>
                    <p className="font-semibold">{driver.name}</p>
                    <p className="text-[13px] text-[#F4F1EA]/55">{driver.email}</p>
                    <p className="mt-1 text-[12px] text-[#F4F1EA]/40">
                      {[driver.carrier, driver.truck, driver.trailer].filter(Boolean).join(" · ") || "Equipment not set"}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <Badge tone={driver.active ? "success" : "danger"}>{driver.active ? "Active" : "Inactive"}</Badge>
                    <button
                      type="button"
                      onClick={() =>
                        void operatorFetch(user, "/api/operator/drivers", {
                          method: "POST",
                          body: JSON.stringify({ action: "active", id: driver.id, active: !driver.active }),
                        }).then(() => query.refetch())
                      }
                      className="text-[12px] font-semibold text-[#E8C979]"
                    >
                      {driver.active ? "Deactivate" : "Reactivate"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <AddDriver user={user} onDone={() => void query.refetch()} />
      </div>
    </div>
  );
}

function AddDriver({ user, onDone }: { user: User; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", password: "", phone: "", carrier: "", truck: "", trailer: "" });
  function set(key: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await operatorFetch(user, "/api/operator/drivers", { method: "POST", body: JSON.stringify(form) });
      toast.success("Driver added. Share the sign-in address and the password you set.");
      setForm({ name: "", email: "", password: "", phone: "", carrier: "", truck: "", trailer: "" });
      onDone();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't add that driver");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="rounded-[18px] border border-[#C9A24B]/30 bg-[#141A24] p-5 lg:sticky lg:top-4 lg:self-start">
      <h2 className="text-[18px] font-semibold">Add a driver</h2>
      <p className="mt-1 text-[13px] text-[#F4F1EA]/50">They sign in with this email and the password you choose. You can change it later in Firebase.</p>
      <div className="mt-4 flex flex-col gap-3">
        <Field id="driverName" label="Name">
          <TextInput id="driverName" value={form.name} onChange={(e) => set("name", e.target.value)} required />
        </Field>
        <Field id="driverEmail" label="Email">
          <TextInput id="driverEmail" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} required />
        </Field>
        <Field id="driverPassword" label="Initial password" hint="At least 8 characters. Share it with the driver, not in chat.">
          <TextInput id="driverPassword" type="password" autoComplete="new-password" value={form.password} onChange={(e) => set("password", e.target.value)} required minLength={8} />
        </Field>
        <Field id="driverPhone" label="Phone">
          <TextInput id="driverPhone" value={form.phone} onChange={(e) => set("phone", e.target.value)} />
        </Field>
        <Field id="carrier" label="Carrier">
          <TextInput id="carrier" value={form.carrier} onChange={(e) => set("carrier", e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field id="truck" label="Truck">
            <TextInput id="truck" value={form.truck} onChange={(e) => set("truck", e.target.value)} />
          </Field>
          <Field id="trailer" label="Trailer">
            <TextInput id="trailer" value={form.trailer} onChange={(e) => set("trailer", e.target.value)} />
          </Field>
        </div>
        <GoldButton type="submit" loading={busy}>
          Add driver
        </GoldButton>
      </div>
    </form>
  );
}
