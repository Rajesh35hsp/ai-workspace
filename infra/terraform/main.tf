data "azurerm_client_config" "current" {}

resource "random_string" "suffix" {
  length  = 6
  upper   = false
  special = false
}

resource "random_password" "sql" {
  length           = 32
  special          = true
  override_special = "!#$%&*()-_=+[]{}"
}

locals {
  name_suffix = random_string.suffix.result
  common_tags = {
    environment = var.environment
    project     = "document-workspace-prototype"
    managed_by  = "terraform"
  }
}

resource "azurerm_resource_group" "this" {
  name     = var.resource_group_name
  location = var.location
  tags     = local.common_tags
}

resource "azurerm_storage_account" "this" {
  name                     = "stworkspace${local.name_suffix}"
  resource_group_name      = azurerm_resource_group.this.name
  location                 = azurerm_resource_group.this.location
  account_tier             = "Standard"
  account_replication_type = "LRS"
  min_tls_version          = "TLS1_2"
  tags                     = local.common_tags

  blob_properties {
    cors_rule {
      allowed_headers    = ["*"]
      allowed_methods    = ["PUT"]
      allowed_origins    = ["http://localhost:4200"]
      exposed_headers    = ["ETag", "x-ms-request-id"]
      max_age_in_seconds = 3600
    }
  }
}

resource "azurerm_storage_container" "documents" {
  name                  = "documents"
  storage_account_id    = azurerm_storage_account.this.id
  container_access_type = "private"
}

resource "azurerm_storage_container" "processed" {
  name                  = "processed"
  storage_account_id    = azurerm_storage_account.this.id
  container_access_type = "private"
}

resource "azurerm_role_assignment" "developer_blob_delegator" {
  scope                = azurerm_storage_account.this.id
  role_definition_name = "Storage Blob Delegator"
  principal_id         = data.azurerm_client_config.current.object_id
}

resource "azurerm_role_assignment" "developer_documents_blob_contributor" {
  scope                = azurerm_storage_container.documents.id
  role_definition_name = "Storage Blob Data Contributor"
  principal_id         = data.azurerm_client_config.current.object_id
}

resource "azurerm_storage_table" "ingestion_state" {
  name               = "IngestionState"
  storage_account_id = azurerm_storage_account.this.id
}

resource "azurerm_servicebus_namespace" "this" {
  name                = "sb-workspace-${local.name_suffix}"
  location            = azurerm_resource_group.this.location
  resource_group_name = azurerm_resource_group.this.name
  sku                 = "Basic"
  tags                = local.common_tags
}

resource "azurerm_servicebus_queue" "queues" {
  for_each = toset([
    "q.ingest",
    "q.extract",
    "q.chunk",
    "q.enrich",
    "q.embed",
    "q.index",
    "q.delete",
    "q.quarantine"
  ])

  name         = each.key
  namespace_id = azurerm_servicebus_namespace.this.id

  requires_duplicate_detection         = false
  max_delivery_count                   = 10
  lock_duration                        = "PT5M"
  dead_lettering_on_message_expiration = true
}

resource "azurerm_mssql_server" "this" {
  name                          = "sql-workspace-${local.name_suffix}"
  resource_group_name           = azurerm_resource_group.this.name
  location                      = azurerm_resource_group.this.location
  version                       = "12.0"
  administrator_login           = var.sql_administrator_login
  administrator_login_password  = random_password.sql.result
  public_network_access_enabled = var.sql_public_access
  minimum_tls_version           = "1.2"
  tags                          = local.common_tags

  azuread_administrator {
    login_username = "TerraformSignedInUser"
    object_id      = data.azurerm_client_config.current.object_id
    tenant_id      = data.azurerm_client_config.current.tenant_id
  }
}

resource "azurerm_mssql_database" "workspace" {
  name      = "workspace"
  server_id = azurerm_mssql_server.this.id
  sku_name  = "Basic"
  tags      = local.common_tags
}

resource "azurerm_mssql_firewall_rule" "azure_services" {
  name             = "AllowAzureServices"
  server_id        = azurerm_mssql_server.this.id
  start_ip_address = "0.0.0.0"
  end_ip_address   = "0.0.0.0"
}

resource "azurerm_mssql_firewall_rule" "developer" {
  count            = var.developer_ip_address == "" ? 0 : 1
  name             = "DeveloperMachine"
  server_id        = azurerm_mssql_server.this.id
  start_ip_address = var.developer_ip_address
  end_ip_address   = var.developer_ip_address
}

resource "azurerm_search_service" "this" {
  name                = "search-workspace-${local.name_suffix}"
  resource_group_name = azurerm_resource_group.this.name
  location            = azurerm_resource_group.this.location
  sku                 = "free"
  tags                = local.common_tags
}

resource "azurerm_cognitive_account" "openai" {
  name                = "oai-workspace-${local.name_suffix}"
  resource_group_name = azurerm_resource_group.this.name
  location            = var.openai_location
  kind                = "OpenAI"
  sku_name            = "S0"
  tags                = local.common_tags
}

resource "azurerm_cognitive_deployment" "embedding" {
  name                 = "text-embedding-3-small"
  cognitive_account_id = azurerm_cognitive_account.openai.id

  model {
    format  = "OpenAI"
    name    = "text-embedding-3-small"
    version = "1"
  }

  sku {
    name     = "DataZoneStandard"
    capacity = 1
  }
}

resource "azurerm_cognitive_account" "document_intelligence" {
  name                = "di-workspace-${local.name_suffix}"
  resource_group_name = azurerm_resource_group.this.name
  location            = azurerm_resource_group.this.location
  kind                = "FormRecognizer"
  sku_name            = "F0"
  tags                = local.common_tags
}

resource "azurerm_log_analytics_workspace" "this" {
  name                = "log-workspace-${local.name_suffix}"
  location            = azurerm_resource_group.this.location
  resource_group_name = azurerm_resource_group.this.name
  sku                 = "PerGB2018"
  retention_in_days   = 30
  tags                = local.common_tags
}

resource "azurerm_application_insights" "this" {
  name                = "appi-workspace-${local.name_suffix}"
  location            = azurerm_resource_group.this.location
  resource_group_name = azurerm_resource_group.this.name
  workspace_id        = azurerm_log_analytics_workspace.this.id
  application_type    = "web"
  tags                = local.common_tags
}
