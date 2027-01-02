import { useState } from "preact/hooks";
import { Link } from "platform/ui/router.tsx";
import { addStep, isDone, startOver, stepsOf, tick, type Step } from "../guides.ts";
import { maxLength } from "../schema.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { GuideSheet, StepSheet } from "../ui/forms.tsx";
import { useAbout } from "../ui/parts.tsx";
import { Icon, Screen } from "../ui/widgets.tsx";
import { words } from "../words.ts";
import { Missing } from "./Missing.tsx";

/** How something is done: its steps, which are ticked off while doing it. */
export function Guide({ property, id }: { property: string; id: string }) {
  const store = useStore();
  const { toast } = useApp();
  const [editing, setEditing] = useState<Step | "guide">();
  const [next, setNext] = useState("");
  const guide = store.get("guide", id);
  const about = useAbout(property, guide?.about ?? null);
  if (!guide || guide.scope !== property) return <Missing thing back={`/p/${property}`} />;
  const t = words.guides;
  const steps = stepsOf(store.all("step", property), id);
  const done = steps.filter(isDone).length;
  const canEdit = store.can("editor", property);
  return (
    <Screen
      title={guide.name}
      back={about?.href ?? `/p/${property}`}
      action={
        canEdit && (
          <button type="button" class="icon-button" aria-label={t.editing} onClick={() => setEditing("guide")}>
            <Icon name="edit" />
          </button>
        )
      }
    >
      {(about || guide.occasion.trim()) && (
        <p class="way">
          {about && <Link href={about.href}>{about.name}</Link>}
          {about && guide.occasion.trim() && " · "}
          {guide.occasion.trim()}
        </p>
      )}
      {steps.length === 0 && <p class="lead">{canEdit ? t.noSteps : t.steps(0)}</p>}
      {steps.length > 0 && (
        <div class="progress">
          <progress value={done} max={steps.length} aria-label={t.done(done, steps.length)} />
          <span>{done === steps.length ? t.allDone : t.done(done, steps.length)}</span>
          {/* Also when nothing is ticked, so that nothing moves with the first tick. */}
          <button
            type="button"
            class="quiet"
            disabled={done === 0}
            onClick={() => {
              const undo = startOver(store, guide);
              toast({ text: t.startedOver, action: { label: words.undo, run: undo } });
            }}
          >
            {t.startOver}
          </button>
        </div>
      )}
      <ol class="steps">
        {steps.map((step, i) => (
          <StepRow key={step.id} step={step} number={i + 1} canEdit={canEdit} onEdit={() => setEditing(step)} />
        ))}
      </ol>
      {canEdit && (
        <form
          class="add"
          onSubmit={(e) => {
            e.preventDefault();
            if (!next.trim()) return;
            addStep(store, guide, next.trim());
            setNext("");
          }}
        >
          <input aria-label={t.nextStep} placeholder={steps.length === 0 ? t.stepHint : t.nextStep} value={next} maxLength={maxLength.step.text} autocomplete="off" enterKeyHint="done" onInput={(e) => setNext(e.currentTarget.value)} />
          <button type="submit" disabled={!next.trim()}>
            {words.add}
          </button>
        </form>
      )}
      {editing === "guide" && <GuideSheet scope={property} about={guide.about} guide={guide} onClose={() => setEditing(undefined)} />}
      {editing && editing !== "guide" && <StepSheet guide={guide} step={editing} onClose={() => setEditing(undefined)} />}
    </Screen>
  );
}

/** One step. Ticking it off is an edit like any other, so those who can only view see the round, and can't tick. */
function StepRow({ step, number, canEdit, onEdit }: { step: Step; number: number; canEdit: boolean; onEdit: () => void }) {
  const store = useStore();
  const about = useAbout(step.scope, step.about);
  const done = isDone(step);
  const t = words.guides;
  return (
    <li class={done ? "done" : undefined}>
      <button type="button" class="tick" aria-label={t.tick(number)} aria-pressed={done} disabled={!canEdit} onClick={() => tick(store, step, !done)}>
        {done && <Icon name="check" />}
      </button>
      <div>
        <p>{step.text}</p>
        {about && (
          <Link href={about.href} class="leads">
            {about.name} <Icon name="next" />
          </Link>
        )}
      </div>
      {canEdit && (
        <button type="button" class="icon-button quiet" aria-label={t.editStep(number)} onClick={onEdit}>
          <Icon name="edit" />
        </button>
      )}
    </li>
  );
}
