variable "resource_group_name" {
  description = "Resource group managed by Terraform."
  type        = string
  default     = "rg-ai-workspace-dev"
}

variable "location" {
  description = "Azure region for the demo environment."
  type        = string
  default     = "centralindia"
}

variable "openai_location" {
  description = "Azure region for the Azure OpenAI account. This may differ from the main region."
  type        = string
  default     = "southindia"
}

variable "environment" {
  description = "Short environment name used in tags and resource names."
  type        = string
  default     = "dev"
}

variable "sql_administrator_login" {
  description = "Azure SQL administrator login."
  type        = string
  default     = "workspaceadmin"
}

variable "sql_public_access" {
  description = "Whether the SQL server accepts public network connections."
  type        = bool
  default     = true
}

variable "developer_ip_address" {
  description = "Optional public IPv4 address allowed to connect to Azure SQL."
  type        = string
  default     = ""
}
