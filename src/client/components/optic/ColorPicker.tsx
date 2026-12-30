import { type FocusEvent, useState } from "react";
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import { CaretDownIcon } from "@phosphor-icons/react";
import { HexColorPicker } from "react-colorful";
import { Input } from "@/client/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/client/components/ui/popover";

const hexPattern = /^#?([\da-f]{6})$/i;

enum Channel {
  Red = "R",
  Green = "G",
  Blue = "B",
}

function validChannel(text: string) {
  return /^\d{1,3}$/.test(text) && Number(text) <= 255;
}

/** A controlled #RRGGBB field. Only the text being edited can be incomplete. */
export function ColorPicker({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (color: string) => void;
}) {
  const beside = useMediaQuery("(min-width: 1024px)", { noSsr: true });
  const [draft, setDraft] = useState<{
    field: Channel | "Hex";
    text: string;
  }>();
  const hex = value.toUpperCase();
  const hexText = draft?.field === "Hex" ? draft.text : hex;
  const inputProps = {
    autoComplete: "off",
    spellCheck: false,
    onFocus: (event: FocusEvent<HTMLInputElement>) =>
      event.currentTarget.select(),
    onBlur: () => setDraft(undefined),
  };

  return (
    <Popover onOpenChange={() => setDraft(undefined)}>
      <PopoverTrigger
        id={id}
        className="o-input o-color-trigger o-tnum"
        aria-describedby={id + "-value"}
      >
        <span className="o-color-swatch" style={{ backgroundColor: value }} />
        <span id={id + "-value"}>{hex}</span>
        <CaretDownIcon aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        aria-label="Choose color"
        className="o-color-pop"
        side={beside ? "right" : "bottom"}
        align={beside ? "center" : "end"}
        sideOffset={({ side }) => (side === "right" ? 36 : 8)}
      >
        <HexColorPicker color={value} onChange={onChange} />
        <div className="o-color-values o-tnum">
          {Object.entries(Channel).map(([name, channel], index) => {
            const start = 1 + index * 2;
            const byte = value.slice(start, start + 2);
            const text =
              draft?.field === channel
                ? draft.text
                : String(parseInt(byte, 16));
            return (
              <label key={channel}>
                {channel}
                <Input
                  {...inputProps}
                  inputMode="numeric"
                  aria-label={name}
                  aria-description="Integer from 0 to 255"
                  value={text}
                  aria-invalid={!validChannel(text)}
                  onChange={(event) => {
                    const next = event.currentTarget.value;
                    setDraft({ field: channel, text: next });
                    if (!validChannel(next)) return;
                    const digits = Number(next).toString(16).padStart(2, "0");
                    onChange(
                      value.slice(0, start) + digits + value.slice(start + 2),
                    );
                  }}
                />
              </label>
            );
          })}
          <label className="o-color-hex">
            Hex
            <Input
              {...inputProps}
              value={hexText}
              placeholder="#RRGGBB"
              aria-description="Six hexadecimal digits, with or without #"
              aria-invalid={!hexPattern.test(hexText)}
              onChange={(event) => {
                const text = event.currentTarget.value.trim();
                setDraft({ field: "Hex", text });
                const match = hexPattern.exec(text);
                if (match) onChange("#" + match[1].toLowerCase());
              }}
            />
          </label>
        </div>
      </PopoverContent>
    </Popover>
  );
}
