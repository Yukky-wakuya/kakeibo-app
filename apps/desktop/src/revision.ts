import { createContext, useContext } from "react";

/** データが変わったことを全画面に知らせるためのカウンタ */
export const RevisionContext = createContext<{ revision: number; bump: () => void }>({
  revision: 0,
  bump: () => {},
});

export const useRevision = () => useContext(RevisionContext);
