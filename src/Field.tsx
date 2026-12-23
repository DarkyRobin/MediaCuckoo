export function Field({
  name,
  value,
  options,
  change,
}: {
  name: string;
  value: string;
  options: string[];
  change: (v: string) => void;
}) {
  return (
    <label>
      {name}
      <select value={value} onChange={(e) => change(e.target.value)}>
        {options.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
}
