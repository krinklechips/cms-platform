# Topline and Macadent CMS

Topline and Macadent use the Serviette CMS sidebar and Payload document editor. The shared `dental-website` module adds **Page headings** and **Products** to each tenant's workspace. Page headings cover Home, the Products overview, and the seven product category pages. The catalogue includes product names, descriptions, images, specs, prices, search tags, and visibility.

## Set up the workspaces

Deploy the CMS with its additive Postgres migration. Configure the hostnames `topline.serviettelab.com` and `macadent.serviettelab.com` to reach the CMS and add both HTTPS origins to `CMS_TRUSTED_ORIGINS`, keeping its existing entries. Use the appropriate tenant's public website origin for signed-out browser tests. The existing super-admin opens both workspaces from their tenant URLs.

Run the setup once per tenant with the matching website checkout and an existing super-admin. Topline's source is the `Topline Dental` subdirectory. Apply the CMS migration first and use the target database's existing deployment environment.

```sh
npm run payload -- run scripts/onboard-dental-website.ts -- --tenant topline \
  --actor-email "$CMS_ADMIN_EMAIL" < "/path/to/toplinedental/Topline Dental/src/data/productCatalog.ts"
npm run payload -- run scripts/onboard-dental-website.ts -- --tenant macadent \
  --actor-email "$CMS_ADMIN_EMAIL" < /path/to/macadent/src/data/productCatalog.ts
```

Review the setup counts, then repeat the commands with `--apply` before the input redirection. They enable the module and create missing records as drafts. Existing content, accounts, and drafts are retained. Products keep their current website identifier so existing images remain available when the CMS image is blank.

After checking each workspace and its publication feed, set `VITE_DENTAL_CMS_ORIGIN` in each website's deployment to its own HTTPS CMS URL and redeploy. Verify the Home and Products headings and one category per site. The new feed serves only published records scoped to the CMS hostname. **Show on website** controls product visibility after publishing. Unpublishing or deleting a CMS override restores the original website listing for an existing product. To remove that listing, publish it with **Show on website** unchecked.

## Inventory

ERPNext is optional. To activate its read-only stock lookup, set these variables on the CMS server, once using the `TOPLINE` prefix and once using `MACADENT`.

- `<TENANT>_ERPNEXT_ORIGIN` is the ERPNext HTTPS origin.
- `<TENANT>_ERPNEXT_API_KEY` and `<TENANT>_ERPNEXT_API_SECRET` identify a dedicated read-only Frappe API user.
- `<TENANT>_ERPNEXT_WAREHOUSE` is the exact warehouse name in ERPNext. Limit the API user's ERPNext permissions to the intended stock data.

In the product editor's **Inventory** tab, save the ERPNext item code and choose **Check ERPNext stock**. The result shows ERPNext's on-hand quantity in the configured warehouse. An item without a matching warehouse record shows that state explicitly. The lookup uses the latest saved item code and is available to the tenant's administrators and platform super-admins on that workspace's hostname.
