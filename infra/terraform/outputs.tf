output "resource_group_name" {
  value = azurerm_resource_group.this.name
}

output "storage_account_name" {
  value = azurerm_storage_account.this.name
}

output "storage_blob_service_uri" {
  value = azurerm_storage_account.this.primary_blob_endpoint
}

output "service_bus_namespace" {
  value = azurerm_servicebus_namespace.this.name
}

output "sql_server_fqdn" {
  value = azurerm_mssql_server.this.fully_qualified_domain_name
}

output "sql_database_name" {
  value = azurerm_mssql_database.workspace.name
}

output "search_endpoint" {
  value = "https://${azurerm_search_service.this.name}.search.windows.net"
}

output "openai_endpoint" {
  value = azurerm_cognitive_account.openai.endpoint
}

output "document_intelligence_endpoint" {
  value = azurerm_cognitive_account.document_intelligence.endpoint
}

output "application_insights_connection_string" {
  value     = azurerm_application_insights.this.connection_string
  sensitive = true
}

output "entra_tenant_id" {
  value = data.azuread_client_config.current.tenant_id
}

output "workspace_api_client_id" {
  value = azuread_application.workspace_api.client_id
}

output "workspace_api_scope" {
  value = "api://ai-workspace-api-${var.environment}/Workspace.Access"
}

output "workspace_spa_client_id" {
  value = azuread_application.workspace_spa.client_id
}
