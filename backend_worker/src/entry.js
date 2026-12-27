// Edge Worker + Durable Object entrypoint skeleton (template only).
import { DurableObject } from "cloudflare:workers";
import worker, { createCoordinatorClass } from "./worker.js";

export const PathwayCoordinator = createCoordinatorClass(DurableObject);
export default worker;
