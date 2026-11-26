import type { QuoteStyle } from "@/lib/community/types";

export function QuoteCard({ quote, style }: { quote: string; style: QuoteStyle }) {
  const size = quote.length > 170 ? "small" : quote.length > 90 ? "medium" : "large";
  return <figure className="quote-card" data-background={style.background} data-font={style.font} data-size={size}>
    <blockquote>{quote}</blockquote>
    {style.attribution && <figcaption>{style.attribution}</figcaption>}
  </figure>;
}
