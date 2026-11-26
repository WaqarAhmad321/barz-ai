interface SectionHeadingProps {
  id: string;
  headline: string;
  line?: string;
}

export function SectionHeading({ id, headline, line }: SectionHeadingProps) {
  return (
    <div>
      <h2 id={id} data-headline className="display-section text-ink">
        {headline}
      </h2>
      {line ? <p className="lead mt-4 md:mt-5">{line}</p> : null}
    </div>
  );
}
