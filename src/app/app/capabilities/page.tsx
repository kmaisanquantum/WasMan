import Link from "next/link";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  CORE_CAPABILITIES,
  DELIVERY_STEPS,
  INDUSTRIES,
  OUTCOMES,
  PROBLEMS,
  WASMAN,
} from "@/lib/capabilities";
import { getIntegrationCatalogue } from "@/modules/integrations";
import { EmptyState } from "@/components/ui/empty-state";

export const dynamic = "force-dynamic";

export const metadata = { title: "Platform capabilities — WasMan" };

export default async function CapabilitiesPage() {
  const catalogue = await getIntegrationCatalogue();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform capabilities"
        description="The WasMan capability areas, connectivity options and operating model for land, maritime and aerial security."
        actions={
          <a
            href={WASMAN.brochureUrl}
            target="_blank"
            rel="noreferrer"
            className="text-sm font-medium text-brand-600 hover:underline"
          >
            View product brochure ↗
          </a>
        }
      />

      <Card className="overflow-hidden">
        <div className="bg-navy-900 px-6 py-8 text-white sm:px-8">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-brand-500">{WASMAN.category}</p>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">{WASMAN.headline}</h2>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300">{WASMAN.summary}</p>
          <div className="mt-5 flex flex-wrap gap-2">
            {WASMAN.benefits.map((benefit) => (
              <span
                key={benefit}
                className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-200"
              >
                {benefit}
              </span>
            ))}
          </div>
        </div>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <p className="font-medium text-slate-900">Built for Papua New Guinea</p>
            <p className="mt-1 text-slate-500">{WASMAN.market}</p>
          </div>
          <div>
            <p className="font-medium text-slate-900">One operational picture</p>
            <p className="mt-1 text-slate-500">
              {WASMAN.introduction} The platform is configured around your sites, fleets, vessels, camera
              estate and response processes.
            </p>
          </div>
        </CardContent>
      </Card>

      <section>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Core capabilities and features</h2>
            <p className="mt-1 text-sm text-slate-500">
              The scope below is the starting point for solution design. The combination delivered for your
              operation is agreed before deployment.
            </p>
          </div>
          <Badge tone="blue">{CORE_CAPABILITIES.length} capability areas</Badge>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {CORE_CAPABILITIES.map((capability) => (
            <Card key={capability.key}>
              <CardContent>
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">{capability.name}</p>
                  <Badge tone={capability.status === "foundation" ? "green" : "slate"}>
                    {capability.statusLabel}
                  </Badge>
                </div>
                <p className="mt-2 text-sm text-slate-500">{capability.description}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Technology and connectivity options</CardTitle>
          <CardDescription>
            Technology is selected to fit the site, the devices and the operating environment. Support for a
            specific protocol, device or platform is confirmed during solution design.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {catalogue.length === 0 ? (
            <EmptyState title="Integration catalogue not initialized" />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {catalogue.map((integration) => (
                <div key={integration.key} className="rounded-lg border border-slate-200 px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-slate-900">{integration.name}</p>
                      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                        {integration.category}
                      </p>
                    </div>
                    <Badge tone="slate">Planned</Badge>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">{integration.description}</p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Business problems addressed</CardTitle>
            <CardDescription>Connected technology is only useful when it removes a real operational constraint.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {PROBLEMS.map((problem, index) => (
              <div key={problem.title} className="rounded-lg border border-slate-200 px-4 py-3">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                  Problem {String(index + 1).padStart(2, "0")}
                </p>
                <p className="mt-1 text-sm font-medium text-slate-900">{problem.title}</p>
                <p className="mt-1 text-xs text-slate-500">{problem.description}</p>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>What changes for your operation</CardTitle>
            <CardDescription>Success is measured in operational and commercial outcomes, not device counts.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {OUTCOMES.map((outcome) => (
              <div key={outcome.title}>
                <p className="text-sm font-medium text-slate-900">{outcome.title}</p>
                <p className="text-xs text-slate-500">{outcome.description}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Where WasMan fits</CardTitle>
            <CardDescription>The same capability set is configured differently for each operating environment.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {INDUSTRIES.map((industry) => (
              <span key={industry} className="rounded-full bg-slate-100 px-3 py-1.5 text-xs text-slate-700">
                {industry}
              </span>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>From assessment to operation</CardTitle>
            <CardDescription>A structured delivery path keeps technology tied to the operational outcome.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {DELIVERY_STEPS.map((step, index) => (
              <div key={step.title} className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div>
                  <p className="text-sm font-medium text-slate-900">{step.title}</p>
                  <p className="text-xs text-slate-500">{step.description}</p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-slate-900">Looking to modernise your security operations?</p>
            <p className="mt-1 text-sm text-slate-500">
              Discuss a demonstration, pilot deployment or partnership with Deeps Systems.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <a
              href={`mailto:${WASMAN.supportEmail}?subject=WasMan%20demonstration%20request`}
              className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-500"
            >
              Request a demonstration
            </a>
            <Link
              href="/app/integrations"
              className="rounded-md border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              View integrations
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
