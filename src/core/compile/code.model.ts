/** The JSON of one item. */
export type Json = Record<string, unknown>;

/** One item passed between nodes. */
export type Item<T extends Json = Json> = { json: T; binary?: Record<string, unknown> };

/** A Luxon DateTime, as n8n gives it in `$now`, `$today` and `DateTime`: the methods a Code node uses most. */
export interface DateTime {
  toISO(): string | null;
  toISODate(): string | null;
  toFormat(format: string): string;
  toMillis(): number;
  plus(duration: Record<string, number>): DateTime;
  minus(duration: Record<string, number>): DateTime;
  startOf(unit: string): DateTime;
  endOf(unit: string): DateTime;
}

/** The Luxon DateTime class, as n8n gives it in `DateTime`. */
export interface DateTimeClass {
  now(): DateTime;
  fromISO(text: string): DateTime;
  fromMillis(milliseconds: number): DateTime;
}

/** The output of another node, as `$('Node name')` gives it. */
export interface NodeOutput {
  all(): Item[];
  first(): Item;
  last(): Item;
  item: Item;
}

/** What a Code node gives its function in both run modes. */
export interface SharedContext {
  $: (nodeName: string) => NodeOutput;
  $now: DateTime;
  $today: DateTime;
  DateTime: DateTimeClass;
}

/** The context of a Code node that runs once for all items (the default mode): it returns the output items. */
export interface AllItemsContext extends SharedContext {
  $input: { all(): Item[]; first(): Item; last(): Item };
}

/** The context of a Code node that runs once for each item (`mode: 'each'`): it returns that item's output item. */
export interface EachItemContext extends SharedContext {
  $input: { item: Item };
  $json: Json;
}

/** The parameters `code()` returns, spread into the Code node's `parameters`. */
export type CodeParameters = {
  mode: 'runOnceForAllItems' | 'runOnceForEachItem';
  jsCode: string;
};

/** What a Code node function may return: its output, or a promise of it. */
export type MaybePromise<T> = T | Promise<T>;

/** The keys a function's context adds to the base context: the modules it requires. */
export type ModuleKeys<C, Base> = Exclude<keyof C, keyof Base>;

/** `modules` is required, and names every module, when the context adds keys; otherwise it is optional and empty. */
type ModulesOption<C, Base> = [ModuleKeys<C, Base>] extends [never]
  ? { modules?: Record<never, string> }
  : { modules: { [K in ModuleKeys<C, Base>]: string } };

/** The options of `code()` for a function that runs once for all items. */
export type AllItemsOptions<C> = { mode?: 'all' } & ModulesOption<C, AllItemsContext>;
/** The options of `code()` for a function that runs once for each item. */
export type EachItemOptions<C> = { mode: 'each' } & ModulesOption<C, EachItemContext>;
