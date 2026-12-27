CREATE TABLE `ma_deals` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`name` varchar(255) NOT NULL,
	`target` varchar(255) NOT NULL,
	`counterparty` varchar(255),
	`side` enum('venda','compra') NOT NULL,
	`stage` enum('prospeccao','mandato','marketing','loi','diligencia','spa','fechado','perdido') NOT NULL DEFAULT 'prospeccao',
	`currency` varchar(3) NOT NULL DEFAULT 'BRL',
	`enterpriseValue` decimal(20,2),
	`feePct` decimal(6,3),
	`probability` int NOT NULL DEFAULT 10,
	`notes` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `ma_deals_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `wealth_clients` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`name` varchar(255) NOT NULL,
	`baseCurrency` varchar(3) NOT NULL DEFAULT 'BRL',
	`riskProfile` enum('conservador','moderado','arrojado') NOT NULL DEFAULT 'moderado',
	`notes` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `wealth_clients_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `wealth_positions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`clientId` int NOT NULL,
	`symbol` varchar(64) NOT NULL,
	`assetClass` enum('acoes','etf_fundo','renda_fixa','caixa','cripto','alternativo') NOT NULL,
	`currency` varchar(3) NOT NULL,
	`quantity` decimal(24,8) NOT NULL,
	`avgCost` decimal(24,8) NOT NULL,
	`manualPrice` decimal(24,8),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `wealth_positions_id` PRIMARY KEY(`id`)
);
