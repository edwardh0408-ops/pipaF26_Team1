import { useEffect, useState } from "react";
import { CustomersContext, loadCustomers, saveCustomers, toCustomer } from "./customers";

export default function CustomersProvider({ children }) {
  const [customers, setCustomers] = useState(loadCustomers);

  useEffect(() => saveCustomers(customers), [customers]);

  function upsert(list, data) {
    const entry = toCustomer(data);
    const rest = list.filter((c) => c.company_number !== entry.company_number);
    return [entry, ...rest];
  }

  const value = {
    customers,
    isSaved: (number) => customers.some((c) => c.company_number === number),
    save: (data) => setCustomers((list) => upsert(list, data)),
    saveMany: (items) => setCustomers((list) => items.reduce(upsert, list)),
    remove: (number) => setCustomers((list) => list.filter((c) => c.company_number !== number)),
    // Keep a saved company's grade up to date when it is opened again.
    refresh: (data) =>
      setCustomers((list) =>
        list.some((c) => c.company_number === data.company_number) ? upsert(list, data) : list,
      ),
  };
  return <CustomersContext.Provider value={value}>{children}</CustomersContext.Provider>;
}
