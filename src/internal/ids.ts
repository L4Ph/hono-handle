let componentId = 0;

export const nextComponentId = (): string => `h${++componentId}`;
