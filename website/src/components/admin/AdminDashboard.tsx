"use client";

import { useCallback, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { LogOutIcon, RefreshCwIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const API = "https://api.trainy.co.in/v1/admin/stats";
const TOKEN_KEY = "trainy-admin-token";

interface AdminDay {
  date: string;
  newAccounts: number;
  newDevices: number;
  newShares: number;
  clients: number;
  ios: number;
  android: number;
  requests: number;
}

interface AdminStats {
  generatedAt: string;
  totals: {
    accounts: number;
    devices: number;
    iosDevices: number;
    androidDevices: number;
    validatedDevices: number;
    liveActivities: number;
    startTokens: number;
    liveUpdates: number;
    shares: number;
    activeShares: number;
    sharesWithPassport: number;
    followers: number;
  };
  active: {
    accounts1d: number;
    accounts7d: number;
    devices1d: number;
    devices7d: number;
    clientsToday: number;
    clientsYesterday: number;
    clientsPeak7d: number;
    trackedDays: number;
  };
  daily: AdminDay[];
  builds: Array<{ build: string; clients: number }>;
  recentShares: Array<{ name: string; createdAt: string; updatedAt: string; trips: number; followers: number; passport: boolean }>;
  recentDevices: Array<{ platform: string; createdAt: string; updatedAt: string; trips: number; friendTrips: number; validated: boolean }>;
  /** Missing from a server that has not been updated yet. */
  accounts?: Array<{
    name: string;
    /** For support replies; missing from servers before January 2027. */
    email?: string;
    platform: "ios" | "android";
    createdAt: string;
    lastUsedAt: string;
    trips: number;
    pastTrips: number;
    friends: number;
    sharing: boolean;
  }>;
  providers: Array<{ name: string; budget: { used: number; limit: number } | null; circuit: "closed" | "open" | "half_open" }>;
}

type State =
  | { kind: "signedOut"; error?: string }
  | { kind: "loading" }
  | { kind: "ready"; stats: AdminStats }
  | { kind: "failed"; error: string };

const clientsChart = {
  ios: { label: "iPhone", color: "#4f8ef7" },
  android: { label: "Android", color: "#c9701a" },
} satisfies ChartConfig;

const newChart = {
  newDevices: { label: "New devices", color: "#4f8ef7" },
} satisfies ChartConfig;

function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Private windows can block storage; the token then lasts for this visit only.
  }
}

const dayLabel = (date: string) =>
  new Date(`${date}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

function when(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const minutes = Math.round((Date.now() - ms) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(ms).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

export function AdminDashboard() {
  const [token, setToken] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [state, setState] = useState<State>({ kind: "loading" });

  const load = useCallback(async (value: string) => {
    setState({ kind: "loading" });
    try {
      const response = await fetch(API, { headers: { Authorization: `Bearer ${value}` }, cache: "no-store" });
      if (response.status === 401) {
        writeToken(null);
        setToken(null);
        setState({ kind: "signedOut", error: "That token was not accepted." });
        return;
      }
      if (!response.ok) throw new Error(`The server answered ${response.status}.`);
      const body = (await response.json()) as { data: AdminStats };
      setState({ kind: "ready", stats: body.data });
    } catch (error) {
      setState({ kind: "failed", error: error instanceof Error ? error.message : "Could not reach the server." });
    }
  }, []);

  useEffect(() => {
    const saved = readToken();
    if (saved) {
      setToken(saved);
      void load(saved);
    } else {
      setState({ kind: "signedOut" });
    }
  }, [load]);

  const signIn = (event: React.FormEvent) => {
    event.preventDefault();
    const value = draft.trim();
    if (!value) return;
    writeToken(value);
    setToken(value);
    setDraft("");
    void load(value);
  };

  const signOut = () => {
    writeToken(null);
    setToken(null);
    setState({ kind: "signedOut" });
  };

  return (
    <div className="admin dark min-h-dvh bg-background font-sans text-foreground">
      <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold">Trainy numbers</h1>
            <p className="text-sm text-muted-foreground">
              {state.kind === "ready" ? `Updated ${when(state.stats.generatedAt)}` : "Live from the server"}
            </p>
          </div>
          {token && (
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => void load(token)} disabled={state.kind === "loading"}>
                <RefreshCwIcon data-icon="inline-start" />
                Refresh
              </Button>
              <Button variant="ghost" onClick={signOut}>
                <LogOutIcon data-icon="inline-start" />
                Sign out
              </Button>
            </div>
          )}
        </header>

        {state.kind === "signedOut" && <SignIn draft={draft} setDraft={setDraft} onSubmit={signIn} error={state.error} />}
        {state.kind === "loading" && <Loading />}
        {state.kind === "failed" && (
          <Alert variant="destructive">
            <AlertTitle>Could not load the numbers</AlertTitle>
            <AlertDescription>{state.error}</AlertDescription>
          </Alert>
        )}
        {state.kind === "ready" && <Stats stats={state.stats} />}
      </main>
    </div>
  );
}

function SignIn(props: {
  draft: string;
  setDraft: (value: string) => void;
  onSubmit: (event: React.FormEvent) => void;
  error?: string;
}) {
  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle>Admin token</CardTitle>
        <CardDescription>Saved in this browser only. Sign out to remove it.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={props.onSubmit}>
          <FieldGroup>
            <Field data-invalid={props.error ? true : undefined}>
              <FieldLabel htmlFor="token">Token</FieldLabel>
              <Input
                id="token"
                type="password"
                autoComplete="off"
                value={props.draft}
                onChange={(event) => props.setDraft(event.target.value)}
                aria-invalid={props.error ? true : undefined}
              />
              {props.error && <FieldDescription>{props.error}</FieldDescription>}
            </Field>
            <Field orientation="horizontal">
              <Button type="submit">Open dashboard</Button>
            </Field>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}

function Loading() {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-32" />
        ))}
      </div>
      <Skeleton className="h-80" />
    </div>
  );
}

function Kpi(props: { title: string; value: number; detail: string }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{props.title}</CardDescription>
        <CardTitle className="text-3xl tabular-nums">{props.value.toLocaleString("en-IN")}</CardTitle>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">{props.detail}</CardContent>
    </Card>
  );
}

function Stats({ stats }: { stats: AdminStats }) {
  const { totals, active } = stats;
  const daily = stats.daily.map((day) => ({ ...day, label: dayLabel(day.date) }));
  const hasUsage = active.trackedDays > 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi
          title="Using the app today"
          value={active.clientsToday}
          detail={`${active.clientsYesterday} yesterday · best day this week ${active.clientsPeak7d}`}
        />
        <Kpi
          title="Phones with notifications"
          value={totals.devices}
          detail={`${totals.iosDevices} iPhone · ${totals.androidDevices} Android · ${active.devices7d} active this week`}
        />
        <Kpi
          title="Signed-in accounts"
          value={totals.accounts}
          detail={`${active.accounts7d} used this week · ${active.accounts1d} today`}
        />
        <Kpi
          title="Shared journeys"
          value={totals.shares}
          detail={`${totals.activeShares} live · ${totals.followers} followers · ${totals.sharesWithPassport} with passport`}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>People using the app each day</CardTitle>
          <CardDescription>
            Distinct phones that talked to the server, last 30 days.
            {hasUsage
              ? ` Counting started ${active.trackedDays} day${active.trackedDays === 1 ? "" : "s"} ago.`
              : " Counting has just started, so the first day fills in today."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ChartContainer config={clientsChart} className="aspect-auto h-72 w-full">
            <BarChart data={daily} margin={{ left: -16, right: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={24} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={40} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar isAnimationActive={false} dataKey="ios" stackId="clients" fill="var(--color-ios)" stroke="var(--background)" strokeWidth={2} />
              <Bar isAnimationActive={false}
                dataKey="android"
                stackId="clients"
                fill="var(--color-android)"
                stroke="var(--background)"
                strokeWidth={2}
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ChartContainer>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>New phones each day</CardTitle>
            <CardDescription>Phones that turned on train notifications for the first time.</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={newChart} className="aspect-auto h-56 w-full">
              <BarChart data={daily} margin={{ left: -16, right: 8 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={40} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar isAnimationActive={false} dataKey="newDevices" fill="var(--color-newDevices)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>App versions this week</CardTitle>
            <CardDescription>
              Build 6 is the App Store release (1.0.0). Builds 7 and up are TestFlight until they ship.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {stats.builds.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>No app traffic yet</EmptyTitle>
                  <EmptyDescription>Versions show up once phones talk to the server.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Build</TableHead>
                    <TableHead className="text-right">Phone-days</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stats.builds.map((row) => (
                    <TableRow key={row.build}>
                      <TableCell className="font-mono">{row.build}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.clients}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Latest shared journeys</CardTitle>
            <CardDescription>The names people chose to show their friends.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead className="hidden sm:table-cell">Started</TableHead>
                  <TableHead className="text-right">Trips</TableHead>
                  <TableHead className="text-right">Followers</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stats.recentShares.map((share, i) => (
                  <TableRow key={`${share.createdAt}-${i}`}>
                    <TableCell className="max-w-40 truncate">
                      {share.name || "No name"}
                      {share.passport && (
                        <Badge variant="secondary" className="ml-2">
                          Passport
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">{when(share.createdAt)}</TableCell>
                    <TableCell className="text-right tabular-nums">{share.trips}</TableCell>
                    <TableCell className="text-right tabular-nums">{share.followers}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Latest phones</CardTitle>
            <CardDescription>Newest first. No names or tokens, just what each phone follows.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Phone</TableHead>
                  <TableHead className="hidden sm:table-cell">Joined</TableHead>
                  <TableHead>Last seen</TableHead>
                  <TableHead className="text-right">Trips</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stats.recentDevices.map((device, i) => (
                  <TableRow key={`${device.createdAt}-${i}`}>
                    <TableCell>
                      <Badge variant="outline">{device.platform === "android" ? "Android" : "iPhone"}</Badge>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">{when(device.createdAt)}</TableCell>
                    <TableCell className="text-muted-foreground">{when(device.updatedAt)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {device.trips}
                      {device.friendTrips > 0 && ` + ${device.friendTrips} friends`}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {stats.accounts && (
        <Card>
          <CardHeader>
            <CardTitle>Signed-in accounts</CardTitle>
            <CardDescription>
              {stats.accounts.length === totals.accounts
                ? `All ${totals.accounts}, newest first.`
                : `The newest ${stats.accounts.length} of ${totals.accounts}.`}{" "}
              The name is the one they typed into the app. The email is for answering their support requests only: one
              they typed in the app, or the one they shared through Sign in with Apple (often an Apple relay address).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name and email</TableHead>
                  <TableHead>Signed in on</TableHead>
                  <TableHead className="hidden sm:table-cell">Joined</TableHead>
                  <TableHead>Last active</TableHead>
                  <TableHead className="text-right">Trains</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Past trips</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Friends</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stats.accounts.map((account, i) => (
                  <TableRow key={`${account.createdAt}-${i}`}>
                    <TableCell className="max-w-56">
                      <div className="truncate">
                        {account.name || <span className="text-muted-foreground">No name</span>}
                        {account.sharing && (
                          <Badge variant="secondary" className="ml-2">
                            Sharing
                          </Badge>
                        )}
                      </div>
                      {account.email ? (
                        <a href={`mailto:${account.email}`} className="block truncate text-xs text-muted-foreground hover:underline">
                          {account.email}
                        </a>
                      ) : (
                        <span className="block text-xs text-muted-foreground">No email</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{account.platform === "android" ? "Android" : "iPhone"}</Badge>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">{when(account.createdAt)}</TableCell>
                    <TableCell className="text-muted-foreground">{when(account.lastUsedAt)}</TableCell>
                    <TableCell className="text-right tabular-nums">{account.trips}</TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">{account.pastTrips}</TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">{account.friends}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Rail data providers</CardTitle>
          <CardDescription>
            {totals.liveActivities} Live Activities running · {totals.liveUpdates} Android live updates
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Provider</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Calls this month</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stats.providers.map((provider) => (
                <TableRow key={provider.name}>
                  <TableCell>{provider.name}</TableCell>
                  <TableCell>
                    {provider.circuit === "closed" && <Badge variant="secondary">Working</Badge>}
                    {provider.circuit === "half_open" && <Badge variant="outline">Recovering</Badge>}
                    {provider.circuit === "open" && <Badge variant="destructive">Down</Badge>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {provider.budget ? `${provider.budget.used.toLocaleString("en-IN")} of ${provider.budget.limit.toLocaleString("en-IN")}` : "No limit"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
