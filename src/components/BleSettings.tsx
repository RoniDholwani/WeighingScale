import { DEFAULT_OPTIONAL_SERVICES } from "@/services/scale/bleUuids";
import { FIELD } from "./styles";

interface BleSettingsProps {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}

export function BleSettings({ value, disabled, onChange }: BleSettingsProps) {
  return (
    <div className="space-y-1.5">
      <label htmlFor="ble-uuids" className="block text-sm font-medium">
        Additional service UUIDs <span className="font-normal text-slate-500">(optional)</span>
      </label>
      <input
        id="ble-uuids"
        type="text"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Comma separated, 4 hex digits or full UUID"
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        className={`${FIELD} font-mono`}
      />
      <p className="text-xs text-slate-500">
        The browser hides any service not requested before the chooser opens (as
        optionalServices). Enter a scale&apos;s custom service UUIDs here.
      </p>
      <details className="text-xs text-slate-500">
        <summary className="cursor-pointer py-1">
          {DEFAULT_OPTIONAL_SERVICES.length} services requested automatically
        </summary>
        <ul className="mt-1 space-y-1">
          {DEFAULT_OPTIONAL_SERVICES.map((service) => (
            <li key={service.uuid}>
              {service.label}
              <span className="block font-mono break-all">{service.uuid}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
