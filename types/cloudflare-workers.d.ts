declare module "cloudflare:workers" {
  export type WorkflowEvent<Payload> = {
    payload: Payload;
    instanceId: string;
    timestamp: Date;
  };

  export type WorkflowStep = {
    do<Result>(name: string, callback: () => Promise<Result>): Promise<Result>;
  };

  export class WorkflowEntrypoint<Environment, Params> {
    protected env: Environment;
  }
}
