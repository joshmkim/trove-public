interface BadgeProps {
  label: string;
  color?: "blue" | "dark-green" | "green" | "gray-tan";
  pill?: boolean;
}

const colorMap: Record<NonNullable<BadgeProps["color"]>, string> = {
  blue: "bg-blue text-white",
  "dark-green": "bg-dark-green text-white",
  green: "bg-green-500 text-white",
  "gray-tan": "bg-tan text-off-black",
};

export default function Badge({ label, color = "blue", pill = false }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center justify-center text-xs font-semibold ${
        pill ? "px-2.5 py-0.5 rounded-full" : "w-7 h-7 rounded-full"
      } ${colorMap[color]}`}
    >
      {label}
    </span>
  );
}
