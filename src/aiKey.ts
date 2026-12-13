import { createContext, useContext } from 'react';

/**
 * Opens Assistant settings when the person is signed in but no AI key is set, so places that would offer
 * Wattson can say so gently instead of quietly leaving the option out. Undefined otherwise.
 */
export const AddKeyContext = createContext<(() => void) | undefined>(undefined);
export const useAddKey = () => useContext(AddKeyContext);
