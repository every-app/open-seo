import { useId, useState } from "react";
import { Btn, GlassDialog } from "@/client/components/optic";
import { Field, FieldLabel } from "@/client/components/ui/field";
import { Input } from "@/client/components/ui/input";

/** Renames a topic. A saved topic's name moves its prompts into that topic. */
export function RenameTopicDialog({
  topic,
  onClose,
  onRename,
}: {
  topic: string;
  onClose: () => void;
  onRename: (name: string) => void;
}) {
  const inputId = useId();
  const [name, setName] = useState(topic);
  const next = name.trim();
  return (
    <GlassDialog title="Rename topic" closeButton onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onRename(next);
        }}
      >
        <Field>
          <FieldLabel htmlFor={inputId}>Topic name</FieldLabel>
          <Input
            id={inputId}
            autoFocus
            maxLength={100}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <div className="o-dialog-actions">
          <Btn variant="quiet" onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            type="submit"
            variant="primary"
            disabled={!next || next === topic}
          >
            Rename
          </Btn>
        </div>
      </form>
    </GlassDialog>
  );
}
