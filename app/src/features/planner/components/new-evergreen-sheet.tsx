import * as React from "react";
import { TextField } from "@/components/ui/text-field";
import { PickerSheet } from "@/components/ui/picker-sheet";

/**
 * The strip's Add: a name, and Add. The new note is an evergreen, so it
 * has no date and no rule. The field starts empty each time it opens.
 */
export function NewEvergreenSheet({
  open,
  onAdd,
  onClose,
}: {
  open: boolean;
  onAdd: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = React.useState("");
  const [wasOpen, setWasOpen] = React.useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setName("");
    }
  }
  const trimmed = name.trim();
  const add = () => {
    if (trimmed !== "") {
      onAdd(trimmed);
    }
  };
  return (
    <PickerSheet
      open={open}
      onClose={onClose}
      title="New evergreen"
      doneLabel="Add"
      onDone={add}
      doneDisabled={trimmed === ""}
    >
      <TextField
        label="Evergreen name"
        value={name}
        onChangeText={setName}
        onSubmitEditing={add}
        placeholder="Read a novel"
        returnKeyType="done"
        autoFocus
      />
    </PickerSheet>
  );
}
