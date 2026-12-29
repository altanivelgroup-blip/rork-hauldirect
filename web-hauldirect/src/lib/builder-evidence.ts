// Disconnected, tab-memory-only test evidence. No network, Firebase, localStorage or billing.
import { evidenceInputIssue, evidenceImageMatches, evidenceWriteIssue } from "@/lib/evidence";
import type { EvidenceInput } from "@/lib/evidence";
import { previewDriverView } from "@/lib/builder-drivers";
import type { FleetSnapshot } from "@/lib/fleet";
import type { DriverProfile } from "@/lib/haul";

export class BuilderEvidence {
  private files = new Map<string, Blob>();

  // Validate both before and after asynchronous file decoding, against the current actor and state.
  async save(current: () => { data: FleetSnapshot; profiles: DriverProfile[]; actor: string }, expectedActor: string, input: EvidenceInput, commit: (next: FleetSnapshot) => void) {
    const invalid = evidenceInputIssue(input);
    if (invalid) throw new Error(invalid.message);
    const guard = () => {
      const { data, profiles, actor } = current();
      if (actor !== expectedActor) throw new Error("The preview role changed. Open the evidence again.");
      const view = previewDriverView(data, profiles, actor);
      const load = view.loads.find(l => l.id === input.id);
      if (!load || !load.id.startsWith("preview-")) throw new Error("This test shipment isn't available to you.");
      const issue = evidenceWriteIssue(load, input.phase, input.kind);
      if (issue) throw new Error(issue.message);
      return { data, view };
    };
    guard();
    const bytes = await input.file.arrayBuffer();
    if (!evidenceImageMatches(bytes, input.kind)) throw new Error("Image contents do not match the evidence type.");
    const { data, view } = guard();
    const next = structuredClone(data);
    const load = next.loads.find(l => l.id === input.id)!;
    const id = crypto.randomUUID();
    const key = `preview-evidence/${load.id}/${input.phase}/${id}`;
    const at = new Date().toISOString();
    const signoff = load[input.phase];
    if (input.kind === "signature") {
      Object.assign(signoff, { signerName: input.signerName.trim().slice(0,80), signedAt: at, signatureKey: key, signedBy: view.me.name });
    } else {
      signoff.photos.push({ id, key, at, by: view.me.name });
    }
    this.files.set(key, new Blob([bytes], { type: input.file.type }));
    commit(next);
  }

  read(data: FleetSnapshot, profiles: DriverProfile[], actor: string, id: string, key: string): Blob {
    const load = previewDriverView(data, profiles, actor).loads.find(l => l.id === id);
    const allowed = load && [load.pickup, load.delivery].some(s => s.signatureKey === key || s.photos.some(p => p.key === key));
    const file = allowed ? this.files.get(key) : null;
    if (!file) throw new Error("That test evidence isn't available to you.");
    return file;
  }
}
