"use client";
import styles from "./BusinessPlanRenderer.module.css";
import { parseBusinessPlanMarkdown, type BusinessPlanInline } from "@/lib/business-plan-markdown";
function InlineContent({ tokens }: { tokens: BusinessPlanInline[] }) {
  return <>{tokens.map((token, index) => {
    if (token.type === "bold") return <strong key={index}>{token.value}</strong>;
    if (token.type === "italic") return <em key={index}>{token.value}</em>;
    if (token.type === "code") return <code className={styles.inlineCode} key={index}>{token.value}</code>;
    return <span key={index}>{token.value}</span>;
  })}</>;
}
export default function BusinessPlanRenderer({ markdown }: { markdown: string }) {
  const blocks = parseBusinessPlanMarkdown(markdown);
  return <div className={styles.content}>{blocks.map((block, index) => {
    if (block.type === "heading") {
      if (block.level === 2) return <h2 key={index}><InlineContent tokens={block.content} /></h2>;
      if (block.level === 3) return <h3 key={index}><InlineContent tokens={block.content} /></h3>;
      return <h4 key={index}><InlineContent tokens={block.content} /></h4>;
    }
    if (block.type === "list") {
      const List = block.ordered ? "ol" : "ul";
      return <List key={index}>{block.items.map((item, itemIndex) => <li key={itemIndex}><InlineContent tokens={item} /></li>)}</List>;
    }
    return <p key={index}><InlineContent tokens={block.content} /></p>;
  })}</div>;
}
