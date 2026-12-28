import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { Sponsor } from "@/lib/sponsors";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { SponsorStrip } from "@/components/sponsors/SponsorStrip";

const sponsor = (p: Partial<Sponsor>): Sponsor => ({
  id: "s1",
  tournament_id: "t1",
  name: "Acme Sports",
  label: null,
  website_url: null,
  logo_path: null,
  logo_url: null,
  sort_order: 0,
  ...p,
});

describe("SponsorStrip", () => {
  it("renders nothing without sponsors", () => {
    const { container } = render(<SponsorStrip sponsors={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("links out safely on pages", () => {
    render(
      <SponsorStrip
        sponsors={[
          sponsor({ website_url: "https://acme.in/", label: "Title sponsor", logo_url: "https://cdn/x.webp" }),
          sponsor({ id: "s2", name: "Shuttle Co" }),
        ]}
      />,
    );
    const link = screen.getByRole("link", { name: /Acme Sports, Title sponsor/ });
    expect(link).toHaveAttribute("href", "https://acme.in/");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByRole("img", { name: "Acme Sports" })).toHaveAttribute("src", "https://cdn/x.webp");
    // No logo: the name is shown instead.
    expect(screen.getByText("Shuttle Co")).toBeInTheDocument();
    expect(screen.getByText("Supported by")).toBeInTheDocument();
  });

  it("has no links on kiosk screens", () => {
    render(<SponsorStrip variant="screen" heading={null} sponsors={[sponsor({ website_url: "https://acme.in/" })]} />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByText("Supported by")).toBeNull();
    expect(screen.getByText("Acme Sports")).toBeInTheDocument();
  });
});
