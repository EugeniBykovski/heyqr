import { Body, Button, Container, Head, Heading, Html, Preview, Section, Text } from "@react-email/components";

/*
 * HEY-209 design "Alert email · link down / works again" (without the later Henny artwork): the affected code, what
 * happened, since when, that the printed QR needs no reprint, and one button into the signed-in destination editor.
 * All copy arrives translated for the owner's language; `dir` follows it.
 */
type Props = {
  lang: string;
  dir: "ltr" | "rtl";
  preview: string;
  chip: string;
  tone: "bad" | "ok";
  code: string;
  headline: string;
  facts: { label: string; value: string }[];
  body: string;
  cta: string;
  url: string;
  secondary: string;
  footer: string;
};

export function LinkAlertEmail(p: Props) {
  const chip = p.tone === "bad" ? { backgroundColor: "#FDECEC", color: "#A61B1B" } : { backgroundColor: "#E8F6EE", color: "#11663D" };
  return (
    <Html lang={p.lang} dir={p.dir}>
      <Head />
      <Preview>{p.preview}</Preview>
      <Body style={{ backgroundColor: "#F7F7F8", fontFamily: "'DM Sans', Arial, sans-serif", color: "#0D0D12" }}>
        <Container style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 32, margin: "32px auto", maxWidth: 520 }}>
          <Text style={{ margin: "0 0 16px", fontSize: 13, fontWeight: 700 }}>
            HeyQR <span style={{ ...chip, borderRadius: 999, padding: "3px 10px", marginInlineStart: 8, fontSize: 12 }}>{p.chip}</span>
          </Text>
          <Text style={{ margin: 0, fontSize: 13, color: "#6B6B78" }}>{p.code}</Text>
          <Heading style={{ fontSize: 22, lineHeight: "28px", letterSpacing: "-0.02em", margin: "6px 0 16px" }}>{p.headline}</Heading>
          <table role="presentation" style={{ width: "100%", borderCollapse: "collapse", margin: "0 0 16px", fontSize: 14 }}>
            <tbody>
              {p.facts.map((f) => (
                <tr key={f.label}>
                  <th
                    scope="row"
                    style={{
                      textAlign: p.dir === "rtl" ? "right" : "left",
                      verticalAlign: "top",
                      padding: "6px 12px 6px 0",
                      color: "#6B6B78",
                      fontWeight: 500,
                      width: "34%",
                    }}
                  >
                    {f.label}
                  </th>
                  <td style={{ padding: "6px 0", wordBreak: "break-word" }}>{f.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Text style={{ fontSize: 15, lineHeight: "24px", color: "#4A4A57" }}>{p.body}</Text>
          <Section style={{ margin: "20px 0" }}>
            <Button
              href={p.url}
              style={{ backgroundColor: "#5B3BFF", color: "#FFFFFF", borderRadius: 999, padding: "12px 22px", fontWeight: 600 }}
            >
              {p.cta}
            </Button>
          </Section>
          <Text style={{ fontSize: 14, lineHeight: "22px", color: "#4A4A57" }}>{p.secondary}</Text>
          <Text style={{ fontSize: 12, lineHeight: "18px", color: "#6B6B78", marginTop: 24 }}>{p.footer}</Text>
        </Container>
      </Body>
    </Html>
  );
}

LinkAlertEmail.PreviewProps = {
  lang: "en",
  dir: "ltr",
  preview: "Guests who scan see an error. Change the destination; the printed QR stays the same.",
  chip: "Link down",
  tone: "bad",
  code: "Pop-up shop menu · heyqr.me/r/pOp3c7x",
  headline: "Guests who scan this code see an error page",
  facts: [
    { label: "What happened", value: "anareyes.studio/popup-menu returned 404 Not Found" },
    { label: "Since", value: "Dec 1, 08:50 UTC · 2 checks in a row" },
    { label: "Printed QR", value: "Fine, no reprint needed" },
  ],
  body: "Check the page, or point the code to a working page. Printed codes open the new address right away.",
  cta: "Check or change the destination",
  url: "https://www.heyqr.me/dashboard/qr/q1?edit=destination#destination",
  secondary: "Fixed it already? We check again within 10 minutes and tell you when it works.",
  footer: "You get this because destination monitoring is part of your plan for this Dynamic QR code. HeyQR",
} satisfies Props;
export default LinkAlertEmail;
