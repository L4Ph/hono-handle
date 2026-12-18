import { createTodoApp } from "./app.js";

const app = createTodoApp();

export default {
  fetch: app.fetch,
};
