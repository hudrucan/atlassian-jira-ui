import { createContext, useContext } from "react";

export const JiraHostContext = createContext("");

export function useJiraHost() { return useContext(JiraHostContext); }
