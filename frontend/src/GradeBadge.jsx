// Grade letter in its colour, or "—" when there is no grade. Always printed, never colour alone.
export default function GradeBadge({ grade, size = "sm" }) {
  const letter = grade || "—";

  return (
    <span
      className={`grade-badge grade-${size} ${grade ? "band-" + grade : "band-none"}`}
      aria-label={grade ? `Grade ${grade}` : "No grade"}
    >
      {letter}
    </span>
  );
}